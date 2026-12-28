import type { CustomModel, CustomProvider } from "@/lib/db/schema";

export type Model = Pick<
  CustomModel,
  "id" | "modelId" | "displayName" | "isEnabled"
>;
export type Connection = Pick<
  CustomProvider,
  "id" | "name" | "baseUrl" | "format" | "isEnabled"
>;
export type Provider = Connection & { models: Model[] };

export const providerUrl = "/api/settings/providers";

// The SDK appends these paths to the user-supplied base URL.
export const protocols = {
  openai: {
    label: "OpenAI Responses",
    example: "https://api.openai.com/v1",
    path: "/responses",
  },
  "openai-chat": {
    label: "OpenAI 兼容（Chat Completions）",
    example: "https://api.example.com/v1",
    path: "/chat/completions",
  },
  anthropic: {
    label: "Anthropic Messages",
    example: "https://api.anthropic.com/v1",
    path: "/messages",
  },
  alibaba: {
    label: "阿里云百炼（DashScope）",
    example: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    path: "/chat/completions",
  },
};
