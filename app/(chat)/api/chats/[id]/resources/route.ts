import { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import { listChatResources } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return new ChatbotError("bad_request:api").toResponse();
  }
  const documents = await listChatResources({
    chatId: id,
    userId: session.user.id,
  });
  return Response.json(documents, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
