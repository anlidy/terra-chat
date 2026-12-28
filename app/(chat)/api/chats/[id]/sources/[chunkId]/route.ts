import { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import { getChatExcerpt } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { readerLibrary } from "@/lib/rag/reader-library";

const identifiers = z.object({
  id: z.string().uuid(),
  chunkId: z.string().uuid(),
});

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string; chunkId: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const parsed = identifiers.safeParse(await params);
  if (!parsed.success) {
    return new ChatbotError("bad_request:api").toResponse();
  }
  const { id, chunkId } = parsed.data;
  // The bundled example documents are public and never sourced from a user's uploads.
  const example = readerLibrary.find((chunk) => chunk.chunkId === chunkId);
  const excerpt =
    example ??
    (await getChatExcerpt({ chatId: id, userId: session.user.id, chunkId }));
  if (!excerpt) {
    return new ChatbotError("not_found:document").toResponse();
  }
  return Response.json(excerpt, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
