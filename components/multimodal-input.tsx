"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import equal from "fast-deep-equal";
import { CheckIcon, ChevronDownIcon, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  type ChangeEvent,
  type Dispatch,
  memo,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useLocalStorage, useWindowSize } from "usehooks-ts";
import {
  ModelSelector,
  ModelSelectorContent,
  ModelSelectorGroup,
  ModelSelectorInput,
  ModelSelectorItem,
  ModelSelectorList,
  ModelSelectorName,
  ModelSelectorTrigger,
} from "@/components/ai-elements/model-selector";
import type { ChatModel } from "@/lib/ai/models";
import { READER_ID, readerModel } from "@/lib/ai/reader-mode";
import { isTextFile, MAX_TEXT_BYTES } from "@/lib/rag/text-document";
import type { Attachment, ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  PromptInput,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from "./elements/prompt-input";
import { ArrowUpIcon, PaperclipIcon, StopIcon } from "./icons";
import { PreviewAttachment } from "./preview-attachment";
import { SuggestedActions } from "./suggested-actions";
import { ThinkingModeToggle } from "./thinking-mode-toggle";
import { Button } from "./ui/button";

function setCookie(name: string, value: string) {
  const maxAge = 60 * 60 * 24 * 365; // 1 year
  // biome-ignore lint/suspicious/noDocumentCookie: needed for client-side cookie setting
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}`;
}

function PureMultimodalInput({
  chatId,
  input,
  setInput,
  status,
  stop,
  attachments,
  setAttachments,
  messages,
  setMessages,
  sendMessage,
  className,
  selectedModelId,
  onModelChange,
  hasDocuments = false,
}: {
  hasDocuments?: boolean;
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  status: UseChatHelpers<ChatMessage>["status"];
  stop: () => void;
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  messages: UIMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  sendMessage: UseChatHelpers<ChatMessage>["sendMessage"];
  className?: string;
  selectedModelId: string;
  onModelChange?: (modelId: string) => void;
}) {
  const reader = selectedModelId === READER_ID;
  const { data: session } = useSession();
  const textOnly = reader || session?.user.type === "guest";
  const { data: choices } = useSWR<ChatModel[]>(
    "/api/settings/models",
    fetchModels
  );
  const canThink =
    !reader &&
    (!Array.isArray(choices) ||
      choices.find((choice) => choice.id === selectedModelId)
        ?.supportsThinking !== false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { width } = useWindowSize();

  const hasAutoFocused = useRef(false);
  useEffect(() => {
    if (!hasAutoFocused.current && width && width > 768) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
        hasAutoFocused.current = true;
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [width]);

  const [localStorageInput, setLocalStorageInput] = useLocalStorage(
    "input",
    ""
  );

  useEffect(() => {
    if (textareaRef.current) {
      const domValue = textareaRef.current.value;
      // Prefer DOM value over localStorage to handle hydration
      const finalValue = domValue || localStorageInput || "";
      setInput((currentInput) => currentInput || finalValue);
    }
    // Only run once after hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localStorageInput, setInput]);

  useEffect(() => {
    setLocalStorageInput(input);
  }, [input, setLocalStorageInput]);

  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadQueue, setUploadQueue] = useState<string[]>([]);
  const uploading = useRef(false);
  const [pendingDocIds, setPendingDocIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);

  const [thinkingMode, setThinkingMode] = useLocalStorage<"fast" | "thinking">(
    "thinking-mode",
    "fast"
  );

  // A failed status request must not discard a pending document or hide
  // another upload that was queued while this request was in flight.
  useEffect(() => {
    if (!pendingDocIds.length) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const resolved = new Set<string>();
      await Promise.all(
        pendingDocIds.map(async (id) => {
          try {
            const response = await fetch(
              `/api/documents/status?resourceId=${id}`,
              { signal: controller.signal }
            );
            if (!response.ok && response.status !== 404) {
              return;
            }
            const state =
              response.status === 404
                ? "cancelled"
                : (await response.json()).status;
            if (state === "ready") {
              resolved.add(id);
            } else if (state === "failed" || state === "cancelled") {
              resolved.add(id);
              toast.error("文档未能处理，请检查文件后重试。");
              setAttachments((current) =>
                current.filter((file) => file.resourceId !== id)
              );
            }
          } catch {
            // Retry transient network errors on the next poll.
          }
        })
      );
      if (!controller.signal.aborted) {
        setPendingDocIds((current) =>
          current.filter((id) => !resolved.has(id))
        );
      }
    }, 2000);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [pendingDocIds, setAttachments]);

  const submitForm = useCallback(() => {
    window.history.pushState({}, "", `/chat/${chatId}`);

    sendMessage(
      {
        role: "user",
        parts: [
          ...attachments.map((attachment) => ({
            type: "file" as const,
            url: attachment.url,
            filename: attachment.name,
            mediaType: attachment.contentType,
          })),
          {
            type: "text",
            text: input,
          },
        ],
      },
      {
        body: {
          mode: canThink ? thinkingMode : "fast",
        },
      }
    );

    setAttachments([]);
    setLocalStorageInput("");
    setInput("");

    if (width && width > 768) {
      textareaRef.current?.focus();
    }
  }, [
    input,
    setInput,
    attachments,
    sendMessage,
    setAttachments,
    setLocalStorageInput,
    width,
    chatId,
    thinkingMode,
    canThink,
  ]);

  const uploadFile = useCallback(
    async (file: File) => {
      const formData = new FormData();
      if (textOnly) {
        if (!isTextFile(file) || file.size > MAX_TEXT_BYTES) {
          toast.error("当前可上传 64 KB 以内的 TXT 和 Markdown 文件。");
          return;
        }
        formData.append("mode", "reader");
      }
      formData.append("file", file);
      formData.append("chatId", chatId);

      try {
        const response = await fetch("/api/files/upload", {
          method: "POST",
          body: formData,
        });

        if (response.ok) {
          const data = await response.json();
          const { url, pathname, contentType, resourceId, collectionId } = data;

          // Deduplicated uploads reuse an already indexed document.
          if (resourceId && data.status !== "ready") {
            setPendingDocIds((prev) => [...prev, resourceId]);
          }

          return {
            url,
            name: pathname,
            contentType,
            resourceId,
            collectionId,
            alreadyAttached: Boolean(data.alreadyAttached),
          };
        }
        const { error } = await response.json();
        toast.error(error);
      } catch (_error) {
        toast.error("文件上传失败，请重试");
      }
    },
    [chatId, textOnly]
  );

  // The first document can create the conversation. Upload in order so the
  // other files see that chat and can reuse a previously indexed document.
  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) {
        return;
      }
      if (
        uploading.current ||
        status === "streaming" ||
        status === "submitted"
      ) {
        toast.error("请等当前操作结束后再添加文件。");
        return;
      }
      if (files.length + attachments.length > 19) {
        toast.error("每条消息最多可附加 19 个文件。");
        return;
      }
      uploading.current = true;
      try {
        for (const file of files) {
          setUploadQueue([file.name]);
          const attachment = await uploadFile(file);
          if (attachment) {
            setAttachments((current) =>
              current.some((item) => item.url === attachment.url)
                ? current
                : [...current, attachment]
            );
          }
        }
      } finally {
        uploading.current = false;
        setUploadQueue([]);
      }
    },
    [attachments.length, setAttachments, status, uploadFile]
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    uploadFiles(files);
  };

  const handlePaste = useCallback(
    (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter(
        (file) => file.type.startsWith("image/")
      );
      if (files.length) {
        event.preventDefault();
        uploadFiles(files);
      }
    },
    [uploadFiles]
  );

  // Add paste event listener to textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }

    textarea.addEventListener("paste", handlePaste);
    return () => textarea.removeEventListener("paste", handlePaste);
  }, [handlePaste]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current <= 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;
    uploadFiles(Array.from(event.dataTransfer.files));
  };

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: drag-and-drop requires div with event handlers
    // biome-ignore lint/a11y/noStaticElementInteractions: drag-and-drop requires static element event handlers
    <div
      className={cn("relative flex w-full flex-col gap-4", className)}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/5">
          <span className="font-medium text-primary text-sm">
            松开以上传文件
          </span>
        </div>
      )}

      <input
        accept={
          textOnly
            ? ".txt,.md,.markdown,text/plain,text/markdown"
            : "image/jpeg,image/png,image/gif,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,.md,.markdown"
        }
        className="pointer-events-none fixed -top-4 -left-4 size-0.5 opacity-0"
        multiple
        onChange={handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />

      <PromptInput
        className="rounded-[20px] border border-border bg-popover p-2.5 shadow-[0_3px_12px_#231b0e08,0_1px_3px_#231b0e06] transition-[border-color,box-shadow] duration-200 focus-within:border-teal-800/45 focus-within:shadow-[0_4px_18px_#164c4110] sm:p-3 dark:focus-within:border-teal-400/60"
        onSubmit={(event) => {
          event.preventDefault();

          if (
            reader &&
            attachments.some((file) => file.contentType !== "text/plain")
          ) {
            toast.error("请切换到已连接的模型后发送此类附件。");
            return;
          }

          if (!input.trim()) {
            return;
          }

          if (uploadQueue.length > 0 || pendingDocIds.length > 0) {
            toast.error("文件还在处理，请稍等");
            return;
          }

          if (status === "streaming" || status === "submitted") {
            toast.error("请等待本次回复结束");
            return;
          }

          submitForm();
        }}
      >
        {(attachments.length > 0 || uploadQueue.length > 0) && (
          <div
            className="flex flex-row items-end gap-2 overflow-x-scroll"
            data-testid="attachments-preview"
          >
            {attachments.map((attachment) => (
              <PreviewAttachment
                attachment={attachment}
                key={attachment.url}
                onRemove={() => {
                  setAttachments((currentAttachments) =>
                    currentAttachments.filter((a) => a.url !== attachment.url)
                  );
                  if (attachment.resourceId && !attachment.alreadyAttached) {
                    setPendingDocIds((current) =>
                      current.filter((id) => id !== attachment.resourceId)
                    );
                    const scope = attachment.collectionId
                      ? `?collectionId=${attachment.collectionId}`
                      : "";
                    fetch(`/api/resources/${attachment.resourceId}${scope}`, {
                      method: "DELETE",
                    })
                      .then((response) => {
                        if (!response.ok) {
                          throw new Error("Document cleanup failed");
                        }
                      })
                      .catch(() => {
                        toast.error("移除失败，请在对话资料中重试。");
                      });
                  }
                  if (fileInputRef.current) {
                    fileInputRef.current.value = "";
                  }
                }}
              />
            ))}

            {uploadQueue.map((filename) => (
              <PreviewAttachment
                attachment={{
                  url: "",
                  name: filename,
                  contentType: "",
                }}
                isUploading={true}
                key={filename}
              />
            ))}
          </div>
        )}
        <div className="flex flex-row items-start gap-1 sm:gap-2">
          <PromptInputTextarea
            aria-label={reader ? "查询资料" : "发送消息"}
            className="min-h-16 grow resize-none border-0! border-none! bg-transparent p-2 text-base outline-none ring-0 [-ms-overflow-style:none] [scrollbar-width:none] placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 [&::-webkit-scrollbar]:hidden"
            data-testid="multimodal-input"
            maxHeight={200}
            maxLength={2000}
            onChange={handleInput}
            placeholder={
              reader ? "输入关键词或问题…" : "输入消息，Shift + Enter 换行…"
            }
            ref={textareaRef}
            rows={1}
            value={input}
          />
        </div>
        <PromptInputToolbar className="border-top-0! border-t-0! p-0 shadow-none dark:border-0 dark:border-transparent!">
          <PromptInputTools className="gap-0 sm:gap-0.5">
            <AttachmentsButton fileInputRef={fileInputRef} status={status} />
            {reader ? (
              <span className="ml-2 hidden text-muted-foreground text-xs sm:inline">
                TXT / Markdown · 64 KB
              </span>
            ) : (
              canThink && (
                <ThinkingModeToggle
                  onChange={setThinkingMode}
                  value={thinkingMode}
                />
              )
            )}
          </PromptInputTools>

          <div className="flex min-w-0 items-center gap-1">
            <ModelSelectorCompact
              onModelChange={onModelChange}
              selectedModelId={selectedModelId}
            />
            {status === "submitted" || status === "streaming" ? (
              <StopButton setMessages={setMessages} stop={stop} />
            ) : (
              <PromptInputSubmit
                aria-label="发送"
                className="size-11 shrink-0 rounded-full bg-teal-800 text-white transition-colors duration-200 hover:bg-teal-900 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 dark:bg-teal-200 dark:text-teal-950"
                data-testid="send-button"
                disabled={
                  !input.trim() ||
                  uploadQueue.length > 0 ||
                  pendingDocIds.length > 0
                }
                status={status}
              >
                <ArrowUpIcon size={14} />
              </PromptInputSubmit>
            )}
          </div>
        </PromptInputToolbar>
      </PromptInput>
      {messages.length === 0 &&
        !hasDocuments &&
        attachments.length === 0 &&
        uploadQueue.length === 0 && (
          <SuggestedActions
            chatId={chatId}
            reader={reader}
            sendMessage={sendMessage}
          />
        )}
    </div>
  );
}

export const MultimodalInput = memo(
  PureMultimodalInput,
  (prevProps, nextProps) => {
    if (
      prevProps.input !== nextProps.input ||
      prevProps.messages.length !== nextProps.messages.length ||
      prevProps.hasDocuments !== nextProps.hasDocuments ||
      prevProps.chatId !== nextProps.chatId
    ) {
      return false;
    }
    if (prevProps.status !== nextProps.status) {
      return false;
    }
    if (!equal(prevProps.attachments, nextProps.attachments)) {
      return false;
    }
    if (prevProps.selectedModelId !== nextProps.selectedModelId) {
      return false;
    }

    return true;
  }
);

function PureAttachmentsButton({
  fileInputRef,
  status,
}: {
  fileInputRef: React.MutableRefObject<HTMLInputElement | null>;
  status: UseChatHelpers<ChatMessage>["status"];
}) {
  return (
    <Button
      aria-label="上传资料"
      className="h-11 gap-1.5 rounded-lg px-2 text-sm transition-colors hover:bg-accent"
      data-testid="attachments-button"
      disabled={status === "streaming" || status === "submitted"}
      onClick={(event) => {
        event.preventDefault();
        fileInputRef.current?.click();
      }}
      type="button"
      variant="ghost"
    >
      <PaperclipIcon size={16} style={{ width: 16, height: 16 }} />
      <span className="hidden min-[410px]:inline">上传资料</span>
    </Button>
  );
}

const AttachmentsButton = memo(PureAttachmentsButton);

async function fetchModels(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Could not fetch models");
  }
  return response.json();
}

function PureModelSelectorCompact({
  selectedModelId,
  onModelChange,
}: {
  selectedModelId: string;
  onModelChange?: (modelId: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const { data: models } = useSWR<ChatModel[]>(
    "/api/settings/models",
    fetchModels
  );

  const allModels = Array.isArray(models) ? models : [readerModel];
  const byProvider = allModels.reduce(
    (acc, model) => {
      const key = model.provider;
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(model);
      return acc;
    },
    Object.create(null) as Record<string, ChatModel[]>
  );

  const selectedModel = allModels.find((m) => m.id === selectedModelId);

  if (allModels.length === 0) {
    return (
      <Button
        className="h-11 px-2 text-muted-foreground"
        data-testid="model-selector-trigger"
        onClick={() => {
          window.location.href = "/settings/providers";
        }}
        type="button"
        variant="ghost"
      >
        <ModelSelectorName>连接模型</ModelSelectorName>
      </Button>
    );
  }

  return (
    <ModelSelector onOpenChange={setOpen} open={open}>
      <ModelSelectorTrigger asChild>
        <Button
          className="h-11 min-w-0 max-w-[36vw] gap-1 px-2 text-muted-foreground sm:max-w-52"
          data-testid="model-selector-trigger"
          type="button"
          variant="ghost"
        >
          <ModelSelectorName className="truncate text-center">
            {selectedModel?.name ?? "选择模型"}
          </ModelSelectorName>
          <ChevronDownIcon className="size-3.5" />
        </Button>
      </ModelSelectorTrigger>
      <ModelSelectorContent>
        <ModelSelectorInput placeholder="搜索模型" />
        <ModelSelectorList>
          {Object.entries(byProvider).map(([providerKey, providerModels]) => (
            <ModelSelectorGroup heading={providerKey} key={providerKey}>
              {providerModels.map((model) => (
                <ModelSelectorItem
                  key={model.id}
                  keywords={[model.name, providerKey]}
                  onSelect={() => {
                    onModelChange?.(model.id);
                    setCookie("chat-model", model.id);
                    setOpen(false);
                  }}
                  value={model.id}
                >
                  <ModelSelectorName>{model.name}</ModelSelectorName>
                  {model.id === selectedModelId && (
                    <CheckIcon className="ml-auto size-4" />
                  )}
                </ModelSelectorItem>
              ))}
            </ModelSelectorGroup>
          ))}
        </ModelSelectorList>
        <Link
          className="flex min-h-12 items-center gap-2 border-t px-4 text-muted-foreground text-sm hover:bg-muted"
          href="/settings/providers"
          onClick={() => setOpen(false)}
        >
          <SlidersHorizontal className="size-4" />
          连接自己的模型
        </Link>
      </ModelSelectorContent>
    </ModelSelector>
  );
}

const ModelSelectorCompact = memo(PureModelSelectorCompact);

function PureStopButton({
  stop,
  setMessages,
}: {
  stop: () => void;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
}) {
  return (
    <Button
      aria-label="停止生成"
      className="size-11 rounded-full bg-foreground p-1 text-background transition-colors duration-200 hover:bg-foreground/90 disabled:bg-muted disabled:text-muted-foreground"
      data-testid="stop-button"
      onClick={(event) => {
        event.preventDefault();
        stop();
        setMessages((messages) => messages);
      }}
    >
      <StopIcon size={14} />
    </Button>
  );
}

const StopButton = memo(PureStopButton);
