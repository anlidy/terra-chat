type Method = "GET" | "POST" | "PATCH" | "DELETE";

class SettingsError extends Error {}

// Show only known, actionable errors. Never echo a rejected request body.
export async function requestSettings<T>(
  url: string,
  method: Method = "GET",
  payload?: Record<string, unknown> | FormData
): Promise<T> {
  const multipart = payload instanceof FormData;
  const response = await fetch(url, {
    method,
    redirect: "error",
    headers:
      payload && !multipart
        ? { "Content-Type": "application/json" }
        : undefined,
    body: multipart ? payload : JSON.stringify(payload),
  });
  if (!response.ok) {
    if (response.status === 401) {
      throw new SettingsError("登录已过期，请重新登录后再试。");
    }
    if (response.status === 404) {
      throw new SettingsError("这项设置已不存在，请刷新页面。");
    }
    if (response.status === 429) {
      throw new SettingsError("请求过于频繁，请稍后重试。");
    }
    throw new Error("Settings request failed");
  }
  return response.json();
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof SettingsError ? error.message : fallback;
}

export const selectStyle =
  "h-11 w-full min-w-0 truncate rounded-md border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-60 md:text-sm dark:focus-visible:outline-teal-300";

export const primaryStyle =
  "min-h-11 bg-teal-800 text-white hover:bg-teal-900 dark:bg-teal-300 dark:text-teal-950 dark:hover:bg-teal-200";
