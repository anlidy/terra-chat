import { z } from "zod";
import { providerAddressAllowed } from "./ai/provider-network";

const providerURL = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine(providerAddressAllowed, "请填写公开的 HTTPS 接口地址。");

export const updateProfileSchema = z.object({
  displayName: z.string().max(100).optional(),
  preferences: z
    .object({
      theme: z.enum(["light", "dark", "system"]).optional(),
      defaultModel: z.string().optional(),
    })
    .optional(),
});

export const createProviderSchema = z.object({
  name: z.string().min(1).max(100),
  baseUrl: providerURL,
  apiKey: z.string().trim().min(1).max(4096),
  format: z.enum(["openai", "openai-chat", "anthropic", "alibaba"]),
});

export const updateProviderSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  baseUrl: providerURL.optional(),
  apiKey: z.string().trim().max(4096).optional(),
  format: z.enum(["openai", "openai-chat", "anthropic", "alibaba"]).optional(),
  isEnabled: z.boolean().optional(),
});

export const createModelSchema = z.object({
  modelId: z.string().min(1).max(200),
  displayName: z.string().min(1).max(200),
});

export const toggleModelSchema = z.object({
  isEnabled: z.boolean(),
});
