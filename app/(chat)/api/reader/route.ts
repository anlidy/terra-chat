import { createUIMessageStream, createUIMessageStreamResponse } from "ai";
import { auth } from "@/app/(auth)/auth";
import { writeReaderResponse } from "@/lib/ai/reader";
import { READER_ID } from "@/lib/ai/reader-mode";
import {
  getChatById,
  saveChat,
  saveMessages,
  updateChatTitleById,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { createCitationBook } from "@/lib/rag/citations";
import { checkMessageLimit } from "@/lib/ratelimit";
import type { ChatMessage } from "@/lib/types";
import { generateUUID, getTextFromMessage } from "@/lib/utils";
import { postRequestBodySchema } from "../chat/schema";

// This endpoint has no model, image, approval or external tool path. Only a
// single plain-text question may search the caller's authorized collections.
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return new ChatbotError("forbidden:chat").toResponse();
  }
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  ) {
    return new ChatbotError("bad_request:api").toResponse();
  }
  const parsed = postRequestBodySchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return new ChatbotError("bad_request:api").toResponse();
  }
  const { id, message, selectedChatModel, mode } = parsed.data;
  if (
    selectedChatModel !== READER_ID ||
    mode !== "fast" ||
    !message ||
    message.parts.some((p) => p.type === "file" && p.mediaType !== "text/plain")
  ) {
    return new ChatbotError("bad_request:api").toResponse();
  }

  try {
    const session = await auth();
    if (!session?.user) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    await checkMessageLimit(request, session.user);
    const userId = session.user.id;
    const chat = await getChatById({ id });
    if (chat && chat.userId !== userId) {
      return new ChatbotError("forbidden:chat").toResponse();
    }
    const query = getTextFromMessage(message);
    const title = Array.from(query.trim().replaceAll(/\s+/gu, " "))
      .slice(0, 48)
      .join("");
    const needsTitle = !chat || chat.title === "New chat";
    if (!chat) {
      await saveChat({ id, userId, title, visibility: "private" });
    } else if (needsTitle) {
      await updateChatTitleById({ chatId: id, title });
    }
    await saveMessages({
      messages: [
        {
          chatId: id,
          id: message.id,
          role: "user",
          parts: message.parts,
          attachments: [],
          createdAt: new Date(),
        },
      ],
    });

    const stream = createUIMessageStream<ChatMessage>({
      generateId: generateUUID,
      execute: async ({ writer }) => {
        writer.write({ type: "start" });
        if (needsTitle) {
          writer.write({
            type: "data-chat-title",
            data: title,
            transient: true,
          });
        }
        const book = createCitationBook((part) => writer.write(part));
        await writeReaderResponse({
          chatId: id,
          userId,
          query,
          signal: request.signal,
          writer,
          book,
        });
      },
      onFinish: async ({ responseMessage, isAborted }) => {
        if (
          !isAborted &&
          responseMessage.parts.some((part) => part.type === "text")
        ) {
          await saveMessages({
            messages: [
              {
                chatId: id,
                id: responseMessage.id,
                role: "assistant",
                parts: responseMessage.parts,
                attachments: [],
                createdAt: new Date(),
              },
            ],
          });
        }
      },
      onError: () => "暂时无法检索资料，请稍后重试。",
    });
    return createUIMessageStreamResponse({ stream });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    return new ChatbotError("offline:chat").toResponse();
  }
}
