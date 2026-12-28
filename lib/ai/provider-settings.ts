import type { CustomProvider } from "@/lib/db/schema";

// Explicit allowlist so future credential fields cannot leak into settings.
export function providerSettings(provider: CustomProvider) {
  const { id, name, format, baseUrl, isEnabled } = provider;
  return { id, name, format, baseUrl, isEnabled };
}
