"use server";

import { generateText, type UIMessage } from "ai";
import { cookies } from "next/headers";
import { auth } from "@/app/(auth)/auth";
import type { VisibilityType } from "@/components/visibility-selector";
import { titlePrompt } from "@/lib/ai/prompts";
import { getTitleModel } from "@/lib/ai/providers";
import {
  deleteMessagesByChatIdAfterTimestamp,
  getChatById,
  getMessageById,
  updateChatVisibilityById,
} from "@/lib/db/queries";
import { getTextFromMessage } from "@/lib/utils";

export async function saveChatModelAsCookie(model: string) {
  const cookieStore = await cookies();
  cookieStore.set("chat-model", model);
}

export async function generateTitleFromUserMessage({
  message,
  userId,
}: {
  message: UIMessage;
  userId: string;
}) {
  const session = await auth();
  if (session?.user?.id !== userId || !userId) {
    throw new Error("Unauthorized");
  }
  const model = await getTitleModel(userId);
  const { text } = await generateText({
    model,
    system: titlePrompt,
    prompt: getTextFromMessage(message),
  });
  return text
    .replace(/^[#*"\s]+/, "")
    .replace(/["]+$/, "")
    .trim();
}

export async function deleteTrailingMessages({ id }: { id: string }) {
  const [message] = await getMessageById({ id });

  if (!message || message.role !== "user") {
    return;
  }

  await requireOwner(message.chatId);
  await deleteMessagesByChatIdAfterTimestamp({
    chatId: message.chatId,
    timestamp: message.createdAt,
  });
}

export async function updateChatVisibility({
  chatId,
  visibility,
}: {
  chatId: string;
  visibility: VisibilityType;
}) {
  if (visibility !== "private" && visibility !== "public") {
    throw new Error("Invalid visibility");
  }
  await requireOwner(chatId);
  await updateChatVisibilityById({ chatId, visibility });
}

async function requireOwner(chatId: string) {
  const session = await auth();
  if (
    !session?.user ||
    (await getChatById({ id: chatId }))?.userId !== session.user.id
  ) {
    throw new Error("Unauthorized");
  }
}
