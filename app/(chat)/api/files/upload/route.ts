import { createHash } from "node:crypto";
import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/app/(auth)/auth";
import { entitlementsByUserType } from "@/lib/ai/entitlements";
import {
  findReusableDocumentResource,
  getChatById,
  getProjectById,
  insertDocumentResource,
  linkResourceToCollection,
  saveChat,
} from "@/lib/db/queries";
import { deleteDocumentBlob } from "@/lib/document-blob";
import { ChatbotError } from "@/lib/errors";
import { RAG_PIPELINE_VERSION } from "@/lib/rag/config";
import { ingest } from "@/lib/rag/ingest";
import { buildSearchText } from "@/lib/rag/search-text";
import {
  isTextFile,
  splitTextDocument,
  TEXT_MEDIA_TYPES,
  TEXT_PIPELINE_VERSION,
  TEXT_STORAGE,
} from "@/lib/rag/text-document";

const DOCUMENT_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ...TEXT_MEDIA_TYPES,
];

const FileSchema = z.object({
  file: z
    .instanceof(Blob)
    .refine((file) => file.size <= 20 * 1024 * 1024, {
      message: "File size should be less than 20MB",
    })
    .refine(
      (file) =>
        [
          "image/jpeg",
          "image/png",
          "image/gif",
          "image/webp",
          ...DOCUMENT_TYPES,
        ].includes(file.type) || isTextFile(file),
      {
        message:
          "File type should be JPEG, PNG, GIF, WebP, PDF, DOCX, XLSX, PPTX, TXT, or Markdown",
      }
    ),
});

const RequestSchema = z.object({
  chatId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const session = await auth();

  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (request.body === null) {
    return new Response("Request body is empty", { status: 400 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const chatId = formData.get("chatId") as string | null;
    const projectId = formData.get("projectId") as string | null;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    }

    if (chatId && projectId) {
      return NextResponse.json(
        { error: "Select one upload destination." },
        { status: 400 }
      );
    }
    if (chatId || projectId) {
      const validatedRequest = RequestSchema.safeParse({
        chatId: chatId ?? undefined,
        projectId: projectId ?? undefined,
      });
      if (!validatedRequest.success) {
        return NextResponse.json(
          { error: "Invalid chatId format" },
          { status: 400 }
        );
      }
    }

    const validatedFile = FileSchema.safeParse({ file });

    if (!validatedFile.success) {
      const errorMessage = validatedFile.error.errors
        .map((error) => error.message)
        .join(", ");
      return NextResponse.json({ error: errorMessage }, { status: 400 });
    }

    const filename = file.name.slice(0, 180);
    const fileBuffer = await file.arrayBuffer();
    const textFile = isTextFile(file);
    const isDocument = textFile || DOCUMENT_TYPES.includes(file.type);
    const guest = session.user.type === "guest";
    if (guest && !textFile) {
      return NextResponse.json(
        {
          error:
            "访客可上传 TXT 和 Markdown 文件。图片和其他文档请登录后上传。",
        },
        { status: 403 }
      );
    }
    const readerMode = guest || formData.get("mode") === "reader";
    if (readerMode && !textFile) {
      return NextResponse.json(
        { error: "资料直查支持 TXT 和 Markdown 文件。" },
        { status: 400 }
      );
    }
    const useTextStore =
      textFile &&
      (readerMode ||
        !process.env.PRIVATE_BLOB_READ_WRITE_TOKEN ||
        !process.env.ZHIPU_API_KEY ||
        file.type !== "text/plain");
    let textChunks: string[] | undefined;
    if (useTextStore) {
      try {
        textChunks = splitTextDocument(fileBuffer);
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error ? error.message : "Invalid text file.",
          },
          { status: 400 }
        );
      }
    }
    let collectionId: string | null = null;
    if (isDocument && !(chatId || projectId)) {
      return NextResponse.json(
        { error: "Choose a project or conversation for this document." },
        { status: 400 }
      );
    }
    if (isDocument && projectId) {
      const existingProject = await getProjectById({
        id: projectId,
        userId: session.user.id,
      });
      if (!existingProject) {
        return NextResponse.json(
          { error: "Project not found" },
          { status: 404 }
        );
      }
      collectionId = existingProject.collectionId;
    } else if (isDocument && chatId) {
      let existingChat = await getChatById({ id: chatId });
      if (!existingChat) {
        await saveChat({
          id: chatId,
          userId: session.user.id,
          title: filename,
          visibility: "private",
        });
        existingChat = await getChatById({ id: chatId });
      }
      if (existingChat?.userId !== session.user.id) {
        return NextResponse.json(
          { error: "You do not have access to this conversation." },
          { status: 403 }
        );
      }
      collectionId = existingChat.collectionId;
    }

    const contentHash = isDocument
      ? createHash("sha256").update(Buffer.from(fileBuffer)).digest("hex")
      : null;

    // Same bytes already indexed for this user: link the existing resource
    // instead of storing, parsing and embedding the file again.
    if (isDocument && contentHash && collectionId) {
      const reusable = await findReusableDocumentResource({
        userId: session.user.id,
        contentHash,
        pipelineVersion: useTextStore
          ? TEXT_PIPELINE_VERSION
          : RAG_PIPELINE_VERSION,
      });
      if (reusable) {
        const attached = await linkResourceToCollection({
          userId: session.user.id,
          collectionId,
          resourceId: reusable.id,
        });
        return NextResponse.json({
          url: `/api/resources/${reusable.id}/content`,
          pathname: filename,
          contentType: useTextStore ? "text/plain" : file.type,
          isDocument: true,
          resourceId: reusable.id,
          collectionId,
          status: "ready",
          deduplicated: true,
          alreadyAttached: !attached,
        });
      }
    }

    if (textChunks && contentHash && collectionId) {
      const { resource } = await insertDocumentResource({
        userId: session.user.id,
        collectionId,
        fileName: filename,
        fileUrl: TEXT_STORAGE,
        resourceLimit:
          entitlementsByUserType[session.user.type].maxStoredDocuments,
        fileType: "txt",
        mimeType: "text/plain",
        fileSize: file.size,
        contentHash,
        pipelineVersion: TEXT_PIPELINE_VERSION,
        textChunks: textChunks.map((content) => ({
          content,
          searchText: buildSearchText(content),
        })),
      });
      return NextResponse.json({
        url: `/api/resources/${resource.id}/content`,
        pathname: filename,
        contentType: "text/plain",
        isDocument: true,
        resourceId: resource.id,
        collectionId,
        status: "ready",
      });
    }
    const pathname = `${session.user.id}/${crypto.randomUUID()}-${filename}`;
    const privateBlobToken = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
    if (isDocument && !privateBlobToken) {
      return NextResponse.json(
        { error: "Private document storage is not configured." },
        { status: 503 }
      );
    }
    const data = isDocument
      ? await put(pathname, fileBuffer, {
          access: "private",
          addRandomSuffix: true,
          token: privateBlobToken,
        })
      : await put(pathname, fileBuffer, {
          access: "public",
          addRandomSuffix: true,
        });

    if (isDocument && (chatId || projectId)) {
      const fileTypeMap: Record<string, string> = {
        "application/pdf": "pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
          "docx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
          "xlsx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation":
          "pptx",
        "text/plain": "txt",
      };
      const fileType = fileTypeMap[file.type];

      let resourceId: string;
      try {
        resourceId = await ingest({
          userId: session.user.id,
          collectionId: collectionId as string,
          fileName: filename,
          fileUrl: data.url,
          fileType,
          mimeType: file.type,
          fileSize: file.size,
          contentHash: contentHash as string,
          buffer: fileBuffer,
        });
      } catch (error) {
        await deleteDocumentBlob(data.url).catch((cleanupError) => {
          console.error("[Upload Cleanup Error]", cleanupError);
        });
        throw error;
      }

      return NextResponse.json({
        url: `/api/resources/${resourceId}/content`,
        pathname: filename,
        contentType: file.type,
        isDocument: true,
        resourceId,
        collectionId,
        status: "queued",
      });
    }

    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof ChatbotError && error.type === "rate_limit") {
      return NextResponse.json(
        { error: "访客资料数量已达上限。请移除不再需要的文件后重试。" },
        { status: 429 }
      );
    }
    console.error("[Upload Error]", error);
    return NextResponse.json(
      { error: "Failed to process request" },
      { status: 500 }
    );
  }
}
