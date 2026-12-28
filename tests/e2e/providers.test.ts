import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "../fixtures";

// This local test double speaks the actual streaming Chat Completions protocol.
// The app still encrypts the key, performs retrieval and uses the real AI SDK.
test("connect a model and follow a streamed citation without giving an upstream any real credentials", async ({
  page,
  chatPage,
  baseURL,
}) => {
  test.skip(
    !baseURL || !["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname),
    "Only run against a local development server"
  );
  const fakeKey = randomUUID();
  const requests: { path?: string; hasKey: boolean; body: string }[] = [];
  const modelId = "test/local-chat";
  const upstream = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
    }
    requests.push({
      path: req.url,
      hasKey: req.headers.authorization === `Bearer ${fakeKey}`,
      body,
    });
    const header = { id: "chatcmpl-local", created: 1, model: modelId };
    if (!JSON.parse(body).stream) {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ...header,
          object: "chat.completion",
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: { role: "assistant", content: "测试文档" },
            },
          ],
        })
      );
      return;
    }
    res.setHeader("Content-Type", "text/event-stream");
    for (const content of [
      "交付日期是",
      "**周五**。 [S",
      "1] 未知 [S99]，代码 `[S1]`",
      "",
    ]) {
      const event = {
        ...header,
        object: "chat.completion.chunk",
        choices: [
          {
            index: 0,
            finish_reason: content ? null : "stop",
            delta: content ? { content } : {},
          },
        ],
      };
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    res.end("data: [DONE]\n\n");
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1`;
  try {
    await page.goto("/settings/providers");
    await page
      .getByRole("button", { name: "添加服务商", exact: true })
      .first()
      .click();
    await page.locator("#provider-name").fill("集成测试");
    await page.locator("#format").selectOption("openai-chat");
    await page.locator("#base-url").fill(url);
    await page.locator("#api-key").fill(fakeKey);
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/settings/providers") &&
        response.request().method() === "POST"
    );
    await page.getByRole("button", { name: "保存并添加模型" }).click();
    const saveResponse = await saved;
    expect(saveResponse.status()).toBe(201);
    const connection = await saveResponse.json();
    expect(connection).not.toHaveProperty("apiKey");
    expect(connection).not.toHaveProperty("apiKeyPreview");
    await page.locator("#model-id").fill(modelId);
    await page.locator("#model-name").fill("本地测试模型");
    await page.getByRole("button", { name: "添加模型", exact: true }).click();
    await expect(
      page.getByRole("checkbox", { name: /本地测试模型/ })
    ).toBeChecked();
    const providers = await (
      await page.request.get("/api/settings/providers")
    ).json();
    expect(providers[0]).not.toHaveProperty("apiKey");
    expect(providers[0]).not.toHaveProperty("apiKeyPreview");
    const path = `/api/settings/providers/${connection.id}`;
    const changed = await page.request.patch(path, {
      data: { baseUrl: "https://example.org/v1" },
    });
    expect(changed.status()).toBe(400);
    expect(requests.length).toBe(0);

    await chatPage.goto();
    await expect(chatPage.getModelSelectorTrigger()).toHaveText("本地测试模型");
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "说明.md",
        mimeType: "text/markdown",
        buffer: Buffer.from("北极星计划的交付日期为周五。"),
      });
    await expect(page.getByTestId("attachments-preview")).toContainText(
      "说明.md"
    );
    await chatPage.sendUserMessage("北极星计划的交付日期");
    const answer = page.getByTestId("message-assistant").first();
    await expect(answer).toContainText("交付日期是周五");
    expect(requests[0].path).toBe("/v1/chat/completions");
    expect(requests[0].hasKey).toBe(true);
    expect(requests[0].body).toContain("交付日期为周五");
    expect(requests[0].body).toContain("[S1]");
    await expect(answer.getByTestId("source-link")).toHaveCount(1);
    await answer.getByTestId("source-link").click();
    await expect(page.getByTestId("source-excerpt")).toContainText(
      "北极星计划"
    );
    await page.reload();
    await expect(answer.getByTestId("source-link")).toHaveCount(1);
    await expect(answer).toContainText("未知 [S99]");
    const disabled = await page.request.patch(path, {
      data: { isEnabled: false },
    });
    expect(disabled.status()).toBe(200);
    expect(await disabled.json()).not.toHaveProperty("apiKey");
    await page.reload();
    await expect(chatPage.getModelSelectorTrigger()).toHaveText("资料直查");
    expect((await page.request.delete(path)).ok()).toBeTruthy();
  } finally {
    upstream.closeAllConnections();
    upstream.close();
  }
});
