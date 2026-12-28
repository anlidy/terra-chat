import { geolocation, ipAddress } from "@vercel/functions";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  extractReasoningMiddleware,
  generateId,
  stepCountIs,
  streamText,
  wrapLanguageModel,
} from "ai";
import { checkBotId } from "botid/server";
import { after } from "next/server";
import { createResumableStreamContext } from "resumable-stream";
import { auth, type UserType } from "@/app/(auth)/auth";
import { applyToolApprovals } from "@/lib/ai/approval";
import { entitlementsByUserType } from "@/lib/ai/entitlements";
import { isUploadedImage } from "@/lib/ai/file-url";
import { downloadAndEncodeImage } from "@/lib/ai/image-utils";
import { promptBuilder } from "@/lib/ai/prompts/builder";
import {
  buildDocsStatusMessage,
  ragContextPrompt,
} from "@/lib/ai/prompts/dynamic-messages";
import { buildTimeSection } from "@/lib/ai/prompts/sections/time";
import type { RequestHints } from "@/lib/ai/prompts/types";
import { enabledConnection, getLanguageModel } from "@/lib/ai/providers";
import { writeReaderResponse } from "@/lib/ai/reader";
import { READER_ID } from "@/lib/ai/reader-mode";
import { createDocument } from "@/lib/ai/tools/artifacts/create-document";
import { requestSuggestions } from "@/lib/ai/tools/artifacts/request-suggestions";
import { updateDocument } from "@/lib/ai/tools/artifacts/update-document";
import { generateImage } from "@/lib/ai/tools/generate-image";
import {
  getDocsStatus,
  getDocumentsStatus,
} from "@/lib/ai/tools/rag/get-docs-status";
import { retrieveDocuments } from "@/lib/ai/tools/rag/retrieve-documents";
import { getWeather } from "@/lib/ai/tools/weather/get-weather";
import { webSearch } from "@/lib/ai/tools/web-search";
import { isProductionEnvironment } from "@/lib/constants";
import {
  createStreamId,
  deleteChatById,
  getChatById,
  getMessageCountByUserId,
  getMessagesByChatId,
  getRetrievalScopeForChat,
  saveChat,
  saveMessages,
  updateChatTitleById,
  updateMessage,
} from "@/lib/db/queries";
import type { DBMessage } from "@/lib/db/schema";
import { deleteDocumentBlob } from "@/lib/document-blob";
import { ChatbotError } from "@/lib/errors";
import { createCitationBook, messageSources } from "@/lib/rag/citations";
import { retrieveDocumentChunks } from "@/lib/rag/retrieve";
import { RetrievalUnavailableError } from "@/lib/rag/types";
import { checkIpRateLimit } from "@/lib/ratelimit";
import type { ChatMessage } from "@/lib/types";
import {
  convertToUIMessages,
  generateUUID,
  getTextFromMessage,
} from "@/lib/utils";
import { generateTitleFromUserMessage } from "../../actions";
import { type PostRequestBody, postRequestBodySchema } from "./schema";

export const maxDuration = 60;

function getStreamContext() {
  try {
    return createResumableStreamContext({ waitUntil: after });
  } catch (_) {
    return null;
  }
}

export { getStreamContext };

/**
 * 检测查询是否过于模糊，不适合做主动检索
 */
function isVagueQuery(query: string): boolean {
  const vaguePatterns = [
    /^(这个?|那个?|该)(文档|文件|资料|内容)/, // "这个文档"、"这文档"
    /^(总结|概括|介绍|说明)(一?下)?$/, // "总结"、"概括一下"
    /^(讲|说)(什么|啥)$/, // "讲什么"
    /^(什么|啥)(内容|东西)$/, // "什么内容"
    /^(帮我?|请)(看|读|分析)(一?下)?$/, // "帮我看一下"
    /^文档(内容|是什么|讲什么)/, // "文档内容"
  ];

  const trimmed = query.trim();
  return vaguePatterns.some((pattern) => pattern.test(trimmed));
}

/**
 * Remove orphaned tool_use parts from assistant messages when the corresponding
 * tool_result is missing from the conversation history. DeepSeek rejects requests
 * where a tool_use block is not immediately followed by a tool_result block.
 */
function filterOrphanedToolUses(messages: DBMessage[]): DBMessage[] {
  const toolResultIds = new Set<string>();
  for (const msg of messages) {
    if (msg.role !== "tool") {
      continue;
    }
    for (const part of msg.parts as Array<{
      type: string;
      toolCallId?: string;
    }>) {
      if (part.type === "tool_result" && part.toolCallId) {
        toolResultIds.add(part.toolCallId);
      }
    }
  }

  if (toolResultIds.size === 0) {
    return messages;
  }

  return messages
    .map((msg) => {
      if (msg.role !== "assistant") {
        return msg;
      }
      const parts = msg.parts as Array<{ type: string; id?: string }>;
      const filteredParts = parts.filter(
        (p) => p.type !== "tool_use" || (p.id && toolResultIds.has(p.id))
      );
      if (filteredParts.length === parts.length) {
        return msg;
      }
      if (filteredParts.length === 0) {
        return null;
      }
      return { ...msg, parts: filteredParts };
    })
    .filter((m): m is DBMessage => m !== null);
}

export async function POST(request: Request) {
  let requestBody: PostRequestBody;

  try {
    const json = await request.json();
    requestBody = postRequestBodySchema.parse(json);
  } catch (_) {
    return new ChatbotError("bad_request:api").toResponse();
  }

  try {
    const {
      id,
      message,
      messages,
      selectedChatModel,
      mode = "fast",
    } = requestBody;

    // BotID verification needs Vercel's request context, including its OIDC token.
    const [botResult, session] = await Promise.all([
      process.env.VERCEL === "1" ? checkBotId() : null,
      auth(),
    ]);

    if (botResult?.isBot) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }

    if (!session?.user) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }

    if (
      message?.parts.some(
        (part) =>
          part.type === "file" &&
          part.mediaType.startsWith("image/") &&
          !isUploadedImage(part.url, session.user.id)
      )
    ) {
      return new ChatbotError("bad_request:api").toResponse();
    }
    const isReader = selectedChatModel === READER_ID;
    if (
      isReader &&
      (!message ||
        messages ||
        message.parts.some(
          (p) => p.type === "file" && p.mediaType !== "text/plain"
        ))
    ) {
      return new ChatbotError("bad_request:api").toResponse();
    }
    const provider = isReader
      ? null
      : (await enabledConnection(selectedChatModel, session.user.id))?.provider;
    if (!isReader && !provider) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    const isThinkingMode = !isReader && mode === "thinking";

    // Validate provider supports thinking mode
    if (
      provider &&
      isThinkingMode &&
      !["anthropic", "openai", "alibaba"].includes(provider.format)
    ) {
      return Response.json(
        { error: "This provider doesn't support thinking mode" },
        { status: 400 }
      );
    }

    await checkIpRateLimit(ipAddress(request));

    const userType: UserType = session.user.type;

    const messageCount = await getMessageCountByUserId({
      id: session.user.id,
      differenceInHours: 1,
    });

    if (messageCount >= entitlementsByUserType[userType].maxMessagesPerHour) {
      return new ChatbotError("rate_limit:chat").toResponse();
    }

    const isToolApprovalFlow = Boolean(messages);

    const chat = await getChatById({ id });
    let messagesFromDb: DBMessage[] = [];
    let titlePromise: Promise<string> | null = null;

    const titleFor = (input: ChatMessage) => {
      const shortTitle =
        getTextFromMessage(input)
          .trim()
          .replaceAll(/\s+/gu, " ")
          .slice(0, 48) || "New chat";
      if (isReader) {
        return Promise.resolve(shortTitle);
      }
      return generateTitleFromUserMessage({
        message: input,
        userId: session.user.id,
      }).catch(() => shortTitle);
    };

    if (chat) {
      if (chat.userId !== session.user.id) {
        return new ChatbotError("forbidden:chat").toResponse();
      }
      if (!isToolApprovalFlow) {
        messagesFromDb = await getMessagesByChatId({ id });
        messagesFromDb = filterOrphanedToolUses(messagesFromDb);
        if (
          chat.title === "New chat" &&
          messagesFromDb.length === 0 &&
          message?.role === "user"
        ) {
          titlePromise = titleFor(message);
        }
      }
    } else if (message?.role === "user") {
      await saveChat({
        id,
        userId: session.user.id,
        title: "New chat",
        visibility: "private",
      });
      titlePromise = titleFor(message);
    }

    let uiMessages: ChatMessage[];
    if (isToolApprovalFlow) {
      if (!chat || !messages) {
        return new ChatbotError("bad_request:api").toResponse();
      }
      const saved = convertToUIMessages(await getMessagesByChatId({ id }));
      const approved = applyToolApprovals(saved, messages as ChatMessage[]);
      if (!approved) {
        return new ChatbotError("bad_request:api").toResponse();
      }
      uiMessages = approved;
    } else {
      uiMessages = [
        ...convertToUIMessages(messagesFromDb),
        message as ChatMessage,
      ];
    }

    const { longitude, latitude, city, country } = geolocation(request);

    const requestHints: RequestHints = {
      longitude,
      latitude,
      city,
      country,
    };

    if (message?.role === "user") {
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
    }

    if (isReader && message) {
      const stream = createUIMessageStream<ChatMessage>({
        generateId: generateUUID,
        execute: async ({ writer }) => {
          writer.write({ type: "start" });
          const book = createCitationBook((part) => writer.write(part));
          await writeReaderResponse({
            chatId: id,
            userId: session.user.id,
            query: getTextFromMessage(message),
            signal: request.signal,
            writer,
            book,
          });
          if (titlePromise) {
            const title = await titlePromise;
            await updateChatTitleById({ chatId: id, title });
            writer.write({
              type: "data-chat-title",
              data: title,
              transient: true,
            });
          }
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
    }
    if (!provider) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
    const filteredUIMessages: ChatMessage[] = uiMessages.map((msg) => {
      if (msg.role !== "user") {
        return msg;
      }
      const parts = msg.parts.filter((p) => {
        // Only keep image files; drop other file parts.
        if (p.type !== "file") {
          return true;
        }
        return IMAGE_TYPES.includes(p.mediaType ?? "");
      });
      return { ...msg, parts };
    });

    // Preprocess image file parts: download, resize, and encode as base64 data URLs
    // so the model provider can correctly handle them in image_url content blocks.
    const processedMessages: ChatMessage[] = await Promise.all(
      filteredUIMessages.map(async (msg) => {
        if (msg.role !== "user") {
          return msg;
        }
        const parts = await Promise.all(
          msg.parts.map(async (p) => {
            if (
              p.type === "file" &&
              IMAGE_TYPES.includes(p.mediaType ?? "") &&
              p.url
            ) {
              try {
                const dataUrl = await downloadAndEncodeImage(
                  p.url,
                  p.mediaType ?? "image/jpeg"
                );
                return { ...p, url: dataUrl };
              } catch (error) {
                console.error("Failed to preprocess image:", error);
                throw new ChatbotError("bad_request:api");
              }
            }
            return p;
          })
        );
        return { ...msg, parts };
      })
    );
    const modelMessages = await convertToModelMessages(processedMessages);

    const stream = createUIMessageStream({
      originalMessages: isToolApprovalFlow ? uiMessages : undefined,
      execute: async ({ writer: dataStream }) => {
        dataStream.write({ type: "start" });
        const book = createCitationBook(
          (part) => dataStream.write(part),
          isToolApprovalFlow
            ? messageSources(uiMessages.at(-1)?.parts ?? [])
            : []
        );
        let model = await getLanguageModel(selectedChatModel, session.user.id);

        // Wrap model with reasoning middleware if thinking mode is enabled
        if (isThinkingMode) {
          model = wrapLanguageModel({
            model,
            middleware: extractReasoningMiddleware({ tagName: "thinking" }),
          });
        }

        // Build provider-specific options for thinking mode
        let providerOptions:
          | {
              anthropic: {
                thinking: { type: "enabled"; budgetTokens: number };
              };
            }
          | { openai: { thinking: { type: "enabled" } } }
          | { alibaba: { enableThinking: true; thinkingBudget: number } }
          | undefined;
        if (isThinkingMode) {
          if (provider.format === "anthropic") {
            providerOptions = {
              anthropic: {
                thinking: { type: "enabled" as const, budgetTokens: 10_000 },
              },
            };
          } else if (provider.format === "openai") {
            providerOptions = {
              openai: {
                thinking: { type: "enabled" as const },
              },
            };
          } else if (provider.format === "alibaba") {
            providerOptions = {
              alibaba: {
                enableThinking: true as const,
                thinkingBudget: 81_920,
              },
            };
          }
        }

        const docsStatus = await getDocsStatus(id, session.user.id);

        // Build static system prompt (built once, reused)
        const staticSystemPrompt = promptBuilder.build({ requestHints });

        // Collect dynamic context strings to prepend to the last user message.
        // These change per-request, so they live here rather than in the static
        // system prompt, which should stay cache-friendly.
        const dynamicContexts: string[] = [buildTimeSection()];

        if (docsStatus.hasDocuments) {
          const docsStatusMsg = buildDocsStatusMessage(docsStatus);
          if (docsStatusMsg) {
            dynamicContexts.push(docsStatusMsg);
          }
        }

        // Proactive retrieval for specific queries
        if (docsStatus.readyCount > 0) {
          const lastUserMsg = [...modelMessages]
            .reverse()
            .find((m) => m.role === "user");
          const content = lastUserMsg?.content;
          const queryText = Array.isArray(content)
            ? content
                .filter(
                  (p): p is { type: "text"; text: string } => p.type === "text"
                )
                .map((p) => p.text)
                .join(" ")
            : (content ?? "");
          if (queryText.length > 2 && !isVagueQuery(queryText)) {
            const retrievalScope = await getRetrievalScopeForChat({
              chatId: id,
              userId: session.user.id,
            });
            const chunks = await retrieveDocumentChunks({
              scope: retrievalScope ?? undefined,
              strategy: process.env.ZHIPU_API_KEY ? "hybrid" : "lexical",
              query: queryText,
              limit: 5,
              useRerank: true,
              signal: request.signal,
            });
            if (chunks.length) {
              dynamicContexts.push(
                ragContextPrompt(
                  chunks.map((c) => book.excerpt(book.register(c)))
                )
              );
            } else {
              dynamicContexts.push(
                "No relevant document excerpts were retrieved. If the user is asking about their documents, try a focused search or explain what information is missing."
              );
            }
          }
        }

        // All tools always available (including retrieveDocuments and getDocumentsStatus)
        const activeTools = [
          "getWeather",
          "webSearch",
          "createDocument",
          "updateDocument",
          "requestSuggestions",
          "retrieveDocuments",
          "getDocumentsStatus",
          "generateImage",
        ];

        // Prepend dynamic context to the last user message instead of inserting
        // separate { role: "system" } messages — providers like Anthropic reject
        // multiple system blocks that are separated by user/assistant messages.
        if (dynamicContexts.length > 0) {
          const dynamicContent = dynamicContexts.join("\n\n");
          const lastUserMsg = [...modelMessages]
            .reverse()
            .find((m) => m.role === "user");
          if (lastUserMsg) {
            if (typeof lastUserMsg.content === "string") {
              lastUserMsg.content = `${dynamicContent}\n\n${lastUserMsg.content}`;
            } else if (Array.isArray(lastUserMsg.content)) {
              lastUserMsg.content = [
                { type: "text", text: `${dynamicContent}\n\n` },
                ...lastUserMsg.content,
              ];
            }
          }
        }

        const result = streamText({
          model,
          abortSignal: request.signal,
          system: staticSystemPrompt,
          messages: modelMessages,
          stopWhen: stepCountIs(5),
          experimental_activeTools: activeTools as never[],
          providerOptions,
          tools: {
            getWeather,
            webSearch,
            createDocument: createDocument({ session, dataStream }),
            updateDocument: updateDocument({ session, dataStream }),
            requestSuggestions: requestSuggestions({ session, dataStream }),
            retrieveDocuments: retrieveDocuments({
              book,
              chatId: id,
              userId: session.user.id,
            }),
            getDocumentsStatus: getDocumentsStatus({
              chatId: id,
              userId: session.user.id,
            }),
            generateImage,
          },
          experimental_telemetry: {
            isEnabled: isProductionEnvironment,
            functionId: "stream-text",
          },
        });

        dataStream.merge(
          result.toUIMessageStream({
            sendReasoning: isThinkingMode,
            sendStart: false,
          })
        );

        if (titlePromise) {
          const title = await titlePromise;
          dataStream.write({
            type: "data-chat-title",
            data: title,
            transient: true,
          });
          await updateChatTitleById({ chatId: id, title });
        }
      },
      generateId: generateUUID,
      onFinish: async ({ responseMessage, isContinuation }) => {
        if (
          !responseMessage.parts.some(
            (p) => p.type === "text" || p.type.startsWith("tool-")
          )
        ) {
          return;
        }
        if (isContinuation) {
          await updateMessage({
            id: responseMessage.id,
            chatId: id,
            parts: responseMessage.parts,
          });
        } else {
          await saveMessages({
            messages: [
              {
                id: responseMessage.id,
                role: responseMessage.role,
                parts: responseMessage.parts,
                createdAt: new Date(),
                attachments: [],
                chatId: id,
              },
            ],
          });
        }
      },
      onError: (error) =>
        error instanceof RetrievalUnavailableError
          ? "暂时无法检索文档，请稍后重试。"
          : "The model could not complete this reply. Please retry.",
    });

    return createUIMessageStreamResponse({
      stream,
      async consumeSseStream({ stream: sseStream }) {
        if (!process.env.REDIS_URL) {
          return;
        }
        try {
          const streamContext = getStreamContext();
          if (streamContext) {
            const streamId = generateId();
            await createStreamId({ streamId, chatId: id });
            await streamContext.createNewResumableStream(
              streamId,
              () => sseStream
            );
          }
        } catch (_) {
          // ignore redis errors
        }
      },
    });
  } catch (error) {
    const vercelId = request.headers.get("x-vercel-id");

    if (error instanceof ChatbotError) {
      return error.toResponse();
    }

    console.error("Unhandled error in chat API:", error, { vercelId });
    return new ChatbotError("offline:chat").toResponse();
  }
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatbotError("bad_request:api").toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }

  const chat = await getChatById({ id });

  if (chat?.userId !== session.user.id) {
    return new ChatbotError("forbidden:chat").toResponse();
  }

  const { chat: deletedChat, fileUrls } = await deleteChatById({ id });
  await Promise.allSettled(fileUrls.map(deleteDocumentBlob));

  return Response.json(deletedChat, { status: 200 });
}

export async function PATCH(request: Request) {
  try {
    const { id, title } = await request.json();

    if (!id || !title) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    const session = await auth();

    if (!session?.user) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }

    const chat = await getChatById({ id });

    if (!chat) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    if (chat.userId !== session.user.id) {
      return new ChatbotError("forbidden:chat").toResponse();
    }

    await updateChatTitleById({ chatId: id, title });

    return Response.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    console.error("Error updating chat title:", error);
    return new ChatbotError("offline:chat").toResponse();
  }
}
