import { z } from "zod";
import { isUploadedImage } from "@/lib/ai/file-url";

const textPartSchema = z.object({
  type: z.enum(["text"]),
  text: z.string().trim().min(1).max(2000),
});

const filePartSchema = z
  .object({
    type: z.enum(["file"]),
    mediaType: z.enum([
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/plain",
    ]),
    name: z.string().min(1).max(180).optional(),
    filename: z.string().min(1).max(180).optional(),
    url: z.union([
      z.string().url(),
      z.string().regex(/^\/api\/resources\/[a-f\d-]{36}\/content$/i),
    ]),
  })
  .refine(
    (part) =>
      part.mediaType.startsWith("image/")
        ? isUploadedImage(part.url)
        : /^\/api\/resources\/[a-f\d-]{36}\/content$/i.test(part.url),
    "Use a file returned by the upload endpoint"
  );

const partSchema = z.union([textPartSchema, filePartSchema]);

const userMessageSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(["user"]),
  parts: z
    .array(partSchema)
    .min(1)
    .max(20)
    .refine(
      (parts) => parts.filter((part) => part.type === "text").length === 1
    ),
});

// For tool approval flows, we accept all messages (more permissive schema)
const messageSchema = z.object({
  id: z.string(),
  role: z.string(),
  parts: z.array(z.any()),
});

export const postRequestBodySchema = z
  .object({
    id: z.string().uuid(),
    // Either a single new message or all messages (for tool approvals)
    message: userMessageSchema.optional(),
    messages: z.array(messageSchema).min(1).optional(),
    selectedChatModel: z.string().min(1).max(256),
    mode: z.enum(["fast", "thinking"]).optional().default("fast"),
  })
  .refine((body) => Boolean(body.message) !== Boolean(body.messages?.length));

export type PostRequestBody = z.infer<typeof postRequestBodySchema>;
