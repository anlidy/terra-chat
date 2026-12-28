import type { ChatModel } from "./models";

export const READER_ID = "terra/reader";
export const readerModel: ChatModel = {
  id: READER_ID,
  name: "资料直查",
  provider: "Terra Chat",
  description: "检索原文，无需模型密钥",
};

export function selectModel(
  models: ChatModel[],
  preferred?: string | null,
  fallback?: string | null
) {
  return (
    [preferred, fallback].find(
      (id) => id === READER_ID || models.some((model) => model.id === id)
    ) ??
    models[0]?.id ??
    READER_ID
  );
}
