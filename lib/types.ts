import type { InferUITool, UIMessage } from "ai";
import { z } from "zod";
import type { ArtifactKind } from "@/components/artifact";
import type { createDocument } from "./ai/tools/artifacts/create-document";
import type { requestSuggestions } from "./ai/tools/artifacts/request-suggestions";
import type { updateDocument } from "./ai/tools/artifacts/update-document";
import type { generateImage } from "./ai/tools/generate-image";
import type { getWeather } from "./ai/tools/weather/get-weather";
import type { Suggestion } from "./db/schema";
import type { DocumentSource } from "./rag/citations";

export type DataPart = { type: "append-message"; message: string };

export const messageMetadataSchema = z.object({
  createdAt: z.string(),
});

export type MessageMetadata = z.infer<typeof messageMetadataSchema>;

type weatherTool = InferUITool<typeof getWeather>;
type createDocumentTool = InferUITool<ReturnType<typeof createDocument>>;
type updateDocumentTool = InferUITool<ReturnType<typeof updateDocument>>;
type requestSuggestionsTool = InferUITool<
  ReturnType<typeof requestSuggestions>
>;
type generateImageTool = InferUITool<typeof generateImage>;

export type ChatTools = {
  getWeather: weatherTool;
  createDocument: createDocumentTool;
  updateDocument: updateDocumentTool;
  requestSuggestions: requestSuggestionsTool;
  generateImage: generateImageTool;
};

export type CustomUIDataTypes = {
  citation: DocumentSource;
  reader: boolean;
  textDelta: string;
  imageDelta: string;
  sheetDelta: string;
  codeDelta: string;
  suggestion: Suggestion;
  appendMessage: string;
  id: string;
  title: string;
  kind: ArtifactKind;
  clear: null;
  finish: null;
  "chat-title": string;
};

export type ChatMessage = UIMessage<
  MessageMetadata,
  CustomUIDataTypes,
  ChatTools
>;

export type Attachment = {
  name: string;
  url: string;
  contentType: string;
  resourceId?: string;
  /** Knowledge collection the document was attached to (chat or project). */
  collectionId?: string;
  alreadyAttached?: boolean;
};
