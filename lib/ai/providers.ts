import { createAlibaba } from "@ai-sdk/alibaba";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { customProvider } from "ai";
import { isTestEnvironment } from "../constants";
import { getEnabledCustomModelsByUserId, getUserProfile } from "../db/queries";
import type { CustomProvider } from "../db/schema";
import { decrypt } from "../encryption";
import { ChatbotError } from "../errors";
import { providerFetch } from "./provider-network";
import { READER_ID } from "./reader-mode";

export const myProvider = isTestEnvironment
  ? (() => {
      const {
        artifactModel,
        chatModel,
        reasoningModel,
        titleModel,
      } = require("./models.mock");
      return customProvider({
        languageModels: {
          "chat-model": chatModel,
          "chat-model-reasoning": reasoningModel,
          "title-model": titleModel,
          "artifact-model": artifactModel,
        },
      });
    })()
  : null;

function createProviderInstance(
  format: CustomProvider["format"],
  baseUrl: string,
  apiKey: string
) {
  const fetch = providerFetch(baseUrl);
  if (format === "anthropic") {
    return createAnthropic({ baseURL: baseUrl, apiKey, fetch });
  }
  if (format === "alibaba") {
    return createAlibaba({ baseURL: baseUrl, apiKey, fetch });
  }
  const openai = createOpenAI({ baseURL: baseUrl, apiKey, fetch });
  return format === "openai-chat" ? openai.chat : openai;
}

export async function enabledConnection(modelId: string, userId: string) {
  const enabled = await getEnabledCustomModelsByUserId({ userId });
  return enabled.find(
    ({ provider, model }) => `${provider.id}/${model.modelId}` === modelId
  );
}

export async function getLanguageModel(modelId: string, userId: string) {
  if (isTestEnvironment && myProvider && !modelId.includes("/")) {
    return myProvider.languageModel(modelId);
  }
  const connection = await enabledConnection(modelId, userId);
  if (!connection) {
    throw new ChatbotError("forbidden:chat");
  }
  const {
    provider,
    model: { modelId: rawModelId },
  } = connection;
  const apiKey = decrypt(provider.apiKey);
  const instance = createProviderInstance(
    provider.format,
    provider.baseUrl,
    apiKey
  );

  return instance(rawModelId);
}

async function getSystemModel(userId: string) {
  const profile = await getUserProfile({ userId });
  const systemModelId = profile?.preferences?.defaultModel;

  if (systemModelId === READER_ID) {
    throw new Error("Select a language model in settings.");
  }
  if (systemModelId) {
    // Validate model ID format before calling getLanguageModel
    if (typeof systemModelId === "string" && systemModelId.includes("/")) {
      try {
        return await getLanguageModel(systemModelId, userId);
      } catch (error) {
        console.error(
          `Failed to get language model with ID "${systemModelId}":`,
          error
        );
        // Fall through to use fallback model
      }
    } else {
      console.error(
        `Invalid defaultModel format: "${systemModelId}". Expected "<provider>/<model>".`
      );
      // Fall through to use fallback model
    }
  }

  const enabledModels = await getEnabledCustomModelsByUserId({ userId });
  if (enabledModels.length === 0) {
    throw new Error(
      "No models available. Please configure a provider in Settings."
    );
  }

  const first = enabledModels[0];
  const fallbackId = `${first.provider.id}/${first.model.modelId}`;
  return getLanguageModel(fallbackId, userId);
}

export async function getTitleModel(userId: string) {
  if (isTestEnvironment && myProvider) {
    return myProvider.languageModel("title-model");
  }
  return await getSystemModel(userId);
}

export async function getArtifactModel(userId: string) {
  if (isTestEnvironment && myProvider) {
    return myProvider.languageModel("artifact-model");
  }
  return await getSystemModel(userId);
}
