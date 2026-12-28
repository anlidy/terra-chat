"use client";

import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { ChatHeader } from "@/components/chat-header";
import { useArtifactSelector } from "@/hooks/use-artifact";
import { useAutoResume } from "@/hooks/use-auto-resume";
import { READER_ID } from "@/lib/ai/reader-mode";
import type { listChatResources } from "@/lib/db/queries";
import type { Vote } from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";
import type { Attachment, ChatMessage } from "@/lib/types";
import { fetcher, fetchWithErrorHandlers, generateUUID } from "@/lib/utils";
import { useDataStream } from "./data-stream-provider";
import { Greeting } from "./greeting";
import { Messages } from "./messages";
import { MultimodalInput } from "./multimodal-input";
import { PROJECTS_CACHE_KEY } from "./project-sidebar";
import { getChatHistoryPaginationKey } from "./sidebar-history";
import { toast } from "./toast";

const Artifact = dynamic(
  () => import("./artifact").then((module) => module.Artifact),
  { ssr: false }
);

function ArtifactContainer(props: ComponentProps<typeof Artifact>) {
  const isVisible = useArtifactSelector((state) => state.isVisible);
  return isVisible ? <Artifact {...props} /> : null;
}

export function Chat({
  id,
  initialMessages,
  initialChatModel,
  isReadonly,
  autoResume,
  project,
  readyResourceCount = 0,
}: {
  id: string;
  initialMessages: ChatMessage[];
  initialChatModel: string;
  isReadonly: boolean;
  autoResume: boolean;
  project?: { id: string; name: string } | null;
  readyResourceCount?: number;
}) {
  const router = useRouter();

  const { mutate } = useSWRConfig();

  // Handle browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      // When user navigates back/forward, refresh to sync with URL
      router.refresh();
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [router]);
  const { appendDataPart, failDataStream, flushDataParts } = useDataStream();

  const [input, setInput] = useState<string>("");
  const [currentModelId, setCurrentModelId] = useState(initialChatModel);
  const currentModelIdRef = useRef(currentModelId);

  useEffect(() => {
    currentModelIdRef.current = currentModelId;
  }, [currentModelId]);

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    regenerate,
    resumeStream,
    addToolApprovalResponse,
  } = useChat<ChatMessage>({
    id,
    messages: initialMessages,
    generateId: generateUUID,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      fetch: fetchWithErrorHandlers,
      prepareSendMessagesRequest(request) {
        const lastMessage = request.messages.at(-1);
        const isToolApprovalContinuation = lastMessage?.role === "assistant";
        return {
          api:
            currentModelIdRef.current === READER_ID
              ? "/api/reader"
              : "/api/chat",
          body: {
            id: request.id,
            ...(isToolApprovalContinuation
              ? { messages: request.messages }
              : { message: lastMessage }),
            selectedChatModel: currentModelIdRef.current,
            ...request.body,
          },
        };
      },
    }),
    onData: (dataPart) => {
      if (
        dataPart.type !== "data-citation" &&
        dataPart.type !== "data-reader"
      ) {
        appendDataPart(dataPart);
      }
    },
    onFinish: () => {
      flushDataParts();
      mutate(`/api/chats/${id}/resources`);
      mutate(unstable_serialize(getChatHistoryPaginationKey));
      mutate(PROJECTS_CACHE_KEY);
    },
    onError: (error) => {
      failDataStream(error.message || "Artifact generation failed.");
      if (error instanceof ChatbotError) {
        toast({
          type: "error",
          description: error.message,
        });
      } else {
        toast({
          type: "error",
          description: error.message || "Oops, an error occurred!",
        });
      }
      // Force status reset on error to prevent stuck state
      mutate(unstable_serialize(getChatHistoryPaginationKey));
      mutate(PROJECTS_CACHE_KEY);
    },
  });

  const handleStop = useCallback(() => {
    failDataStream("Generation stopped. Partial content was preserved.");
    return stop();
  }, [failDataStream, stop]);

  const searchParams = useSearchParams();
  const query = searchParams.get("query");

  const [hasAppendedQuery, setHasAppendedQuery] = useState(false);

  useEffect(() => {
    if (query && !hasAppendedQuery) {
      if (currentModelId !== READER_ID) {
        setInput(query.slice(0, 2000));
        setHasAppendedQuery(true);
        return;
      }
      sendMessage({
        role: "user" as const,
        parts: [{ type: "text", text: query }],
      });

      setHasAppendedQuery(true);
      window.history.replaceState({}, "", `/chat/${id}`);
    }
  }, [query, sendMessage, hasAppendedQuery, id, currentModelId]);

  const { data: votes } = useSWR<Vote[]>(
    messages.length >= 2 ? `/api/vote?chatId=${id}` : null,
    fetcher
  );

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  useAutoResume({
    autoResume,
    initialMessages,
    resumeStream,
    setMessages,
  });

  const isEmpty = messages.length === 0 && !isReadonly;
  const showResources =
    readyResourceCount > 0 ||
    Boolean(project) ||
    messages.some((item) =>
      item.parts.some(
        (part) => part.type === "file" && !part.mediaType.startsWith("image/")
      )
    );
  const { data: resources } = useSWR<
    Awaited<ReturnType<typeof listChatResources>>
  >(
    showResources && !isReadonly ? `/api/chats/${id}/resources` : null,
    fetcher
  );
  const resourceCount = resources
    ? new Set(
        resources
          .filter((file) => file.status === "ready")
          .map((file) => file.id)
      ).size
    : readyResourceCount;
  const hasDocuments = resourceCount > 0 || attachments.length > 0;

  return (
    <>
      <div className="overscroll-behavior-contain flex h-dvh min-w-0 touch-pan-y flex-col bg-background">
        <ChatHeader
          chatId={id}
          isReadonly={isReadonly}
          onRemove={(resourceId) => {
            setAttachments((files) =>
              files.filter((file) => file.resourceId !== resourceId)
            );
          }}
          project={project}
          readyResourceCount={resourceCount}
          showResources={showResources}
        />

        {!isEmpty && (
          <Messages
            addToolApprovalResponse={addToolApprovalResponse}
            chatId={id}
            isReadonly={isReadonly}
            messages={messages}
            regenerate={regenerate}
            selectedModelId={currentModelId}
            setMessages={setMessages}
            status={status}
            votes={votes}
          />
        )}

        <div
          className={
            isEmpty
              ? "flex min-h-0 flex-1 overflow-y-auto"
              : "shrink-0 bg-background"
          }
        >
          <div
            className={
              isEmpty
                ? "mx-auto my-auto w-full max-w-[700px] px-5 pt-6 pb-16 sm:px-8 sm:pb-24"
                : "mx-auto w-full max-w-3xl px-4 pb-4 md:px-6 md:pb-6"
            }
          >
            {isEmpty && (
              <Greeting
                hasDocuments={hasDocuments}
                reader={currentModelId === READER_ID}
              />
            )}
            {!isReadonly && (
              <MultimodalInput
                attachments={attachments}
                chatId={id}
                hasDocuments={hasDocuments}
                input={input}
                messages={messages}
                onModelChange={setCurrentModelId}
                selectedModelId={currentModelId}
                sendMessage={sendMessage}
                setAttachments={setAttachments}
                setInput={setInput}
                setMessages={setMessages}
                status={status}
                stop={handleStop}
              />
            )}
          </div>
        </div>
      </div>

      <ArtifactContainer
        addToolApprovalResponse={addToolApprovalResponse}
        attachments={attachments}
        chatId={id}
        input={input}
        isReadonly={isReadonly}
        messages={messages}
        regenerate={regenerate}
        selectedModelId={currentModelId}
        sendMessage={sendMessage}
        setAttachments={setAttachments}
        setInput={setInput}
        setMessages={setMessages}
        status={status}
        stop={handleStop}
        votes={votes}
      />
    </>
  );
}
