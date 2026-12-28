import { cookies } from "next/headers";
import { Suspense } from "react";
import { Chat } from "@/components/chat";
import { DataStreamHandler } from "@/components/data-stream-handler";
import { getCustomModelsForUser } from "@/lib/ai/custom-models";
import { selectModel } from "@/lib/ai/reader-mode";
import { getUserProfile } from "@/lib/db/queries";
import { generateUUID } from "@/lib/utils";
import { auth } from "../(auth)/auth";

export default function Page() {
  return (
    <Suspense fallback={<div className="flex h-dvh" />}>
      <NewChatPage />
    </Suspense>
  );
}

async function NewChatPage() {
  const cookieStore = await cookies();
  const chatModelFromCookie = cookieStore.get("chat-model");
  const id = generateUUID();

  const session = await auth();
  const [models, profile] = session?.user
    ? await Promise.all([
        getCustomModelsForUser(session.user.id),
        getUserProfile({ userId: session.user.id }),
      ])
    : [[], null];
  const chatModel = selectModel(
    models,
    chatModelFromCookie?.value,
    profile?.preferences?.defaultModel
  );

  return (
    <>
      <Chat
        autoResume={false}
        id={id}
        initialChatModel={chatModel}
        initialMessages={[]}
        isReadonly={false}
        key={id}
      />
      <DataStreamHandler />
    </>
  );
}
