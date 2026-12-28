import { expect } from "@playwright/test";
import { test } from "../fixtures";

const CHAT_URL_REGEX = /\/chat\/[\w-]+/;
const ERROR_TEXT_REGEX = /error|failed|trouble/i;

test.describe("Chat API Integration", () => {
  test.beforeEach(async ({ chatPage }) => {
    await chatPage.goto();
  });

  test("reader explains when no sample matches", async ({ chatPage, page }) => {
    await chatPage.sendUserMessage("Hello");

    const assistantMessage = page.locator("[data-role='assistant']").first();
    await expect(assistantMessage).toBeVisible({ timeout: 30_000 });

    await expect(assistantMessage).toContainText("示例资料里没有找到");
  });

  test("redirects to /chat/:id after sending message", async ({
    chatPage,
    page,
  }) => {
    await chatPage.sendUserMessage("向量检索超时了怎么办？");
    await expect(page).toHaveURL(CHAT_URL_REGEX, { timeout: 10_000 });
    // A client-side URL change happens before the server has saved the turn.
    await expect(page.getByTestId("message-assistant")).toContainText(
      "全文检索"
    );
    await expect(chatPage.getSendButton()).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(CHAT_URL_REGEX);
    await expect(page.getByTestId("message-assistant")).toContainText(
      "全文检索"
    );
  });

  test("shows stop button during generation", async ({ chatPage, page }) => {
    await page.evaluate(() => {
      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;

        if (!url.endsWith("/api/reader")) {
          return originalFetch(input, init);
        }

        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  type: "start",
                  messageId: "assistant-message",
                })}\n\n`
              )
            );
          },
        });

        return Promise.resolve(
          new Response(stream, {
            headers: {
              "content-type": "text/event-stream",
              "x-vercel-ai-ui-message-stream": "v1",
            },
          })
        );
      };
    });

    await chatPage.sendUserMessage("Tell me a long story");
    await expect(chatPage.getStopButton()).toBeVisible({ timeout: 5000 });
  });
});

test.describe("Chat Error Handling", () => {
  test("handles API error gracefully", async ({ chatPage, page }) => {
    await page.route("**/api/reader", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Internal server error" }),
      });
    });

    await chatPage.goto();
    await chatPage.sendUserMessage("Test error");

    await expect(page.getByText(ERROR_TEXT_REGEX).first()).toBeVisible({
      timeout: 5000,
    });
  });
});

test.describe("Suggested Actions", () => {
  test("suggested actions are clickable", async ({ chatPage, page }) => {
    await chatPage.goto();

    await page
      .getByRole("main")
      .getByRole("button", { name: /向量检索超时了怎么办/ })
      .click();
    await expect(page).toHaveURL(CHAT_URL_REGEX, { timeout: 10_000 });
    await expect(page.getByTestId("message-assistant")).toContainText(
      "全文检索"
    );
  });
});
