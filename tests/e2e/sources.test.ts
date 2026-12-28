import { randomUUID } from "node:crypto";
import { expect, test } from "../fixtures";

const chatURL = /\/chat\/[\da-f-]{36}$/;
const sourceURL = /\/api\/chats\/[\da-f-]{36}\/sources\/[\da-f-]{36}$/;

test("a guest can follow a citation, move between passages and reopen after reload on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  await page
    .getByTestId("suggested-actions")
    .first()
    .getByRole("button")
    .first()
    .click();
  await expect(page).toHaveURL(chatURL);
  const links = page.getByTestId("source-link");
  await expect(links).toHaveCount(2);
  await links.first().click();
  const quote = page.getByTestId("source-excerpt");
  await expect(quote).toContainText("向量检索超时");
  await page.getByRole("button", { name: "下一条" }).click();
  await expect(quote).toContainText("RRF");
  await expect(page.getByRole("button", { name: "下一条" })).toBeDisabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBeTruthy();
  await page.keyboard.press("Escape");
  await expect(links.first()).toBeFocused();
  await page.reload();
  await links.first().click();
  await expect(quote).toContainText("向量检索超时");
});

test("private notes use the current chat scope and stop resolving after removal", async ({
  page,
  browser,
  baseURL,
  chatPage,
}) => {
  const text =
    "# 北极星计划\n\n本周把北极星计划的交付日期改为周五。不要将 [S1] 或 ![图](/private.png) 当作链接。\r\n";
  await chatPage.goto();
  const uploaded = page.waitForResponse("**/api/files/upload");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "交付说明.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(text),
    });
  const response = await uploaded;
  expect(response.status()).toBe(200);
  const { url, status } = await response.json();
  expect(status).toBe("ready");
  await expect(page.getByTestId("attachments-preview")).toContainText(
    "交付说明.md"
  );
  await chatPage.sendUserMessage("北极星计划");
  await expect(page).toHaveURL(chatURL);
  await expect(page.getByTestId("message-attachments")).toContainText("MD");
  const answer = page.getByTestId("message-assistant").first();
  await expect(answer).toContainText("周五");
  await expect(answer.getByTestId("source-link")).toHaveCount(1);
  await expect(answer.locator("img")).toHaveCount(0);
  const lookup = page.waitForResponse(sourceURL);
  await answer.getByTestId("source-link").click();
  const resolved = await lookup;
  expect(resolved.status()).toBe(200);
  expect(resolved.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByTestId("source-excerpt")).toContainText("周五");
  expect(await (await page.request.get(url)).text()).toBe(text);
  const other = await browser.newContext({ baseURL });
  try {
    const tab = await other.newPage();
    await tab.goto("/");
    await expect(tab.getByTestId("multimodal-input").first()).toBeVisible();
    expect((await other.request.get(resolved.url())).status()).toBe(404);
    expect((await other.request.get(url)).status()).toBe(404);
  } finally {
    await other.close();
  }

  await page.keyboard.press("Escape");
  await chatPage.sendUserMessage("向量检索超时了怎么办？");
  await expect(page.getByTestId("message-assistant").last()).toContainText(
    "当前资料里没有找到"
  );
  await page.getByRole("button", { name: "管理对话资料" }).click();
  await page.getByRole("button", { name: "移除 交付说明.md" }).click();
  await page.getByRole("button", { name: "确认移除" }).click();
  await expect(page.getByRole("dialog")).toContainText("还没有添加文件");
  await page.keyboard.press("Escape");
  expect((await page.request.get(resolved.url())).status()).toBe(404);
  await page.reload();
  await answer.getByTestId("source-link").click();
  await expect(page.getByRole("dialog")).toContainText("资料已移除");
  await expect(page.getByRole("link", { name: "打开原文件" })).toHaveCount(0);
});

test("unmatched questions never fabricate a reference", async ({
  chatPage,
  page,
}) => {
  await chatPage.goto();
  await chatPage.sendUserMessage("鲸鱼能在海里游多快？");
  const answer = page.getByTestId("message-assistant").first();
  await expect(answer).toContainText("示例资料里没有找到");
  await expect(answer.getByTestId("source-link")).toHaveCount(0);
});

test("one physical file survives removal from one collection and disappears after its last link", async ({
  page,
  chatPage,
}) => {
  await chatPage.goto();
  const note = {
    name: "指南.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("天文台观测预约时间为周一。"),
  };
  const created = await page.request.post("/api/projects", {
    data: { name: "观测记录" },
  });
  const { project } = await created.json();
  const chat = await page.request.post(`/api/projects/${project.id}/chats`);
  const { chatId } = await chat.json();
  const add = async (target: Record<string, string>) => {
    const response = await page.request.post("/api/files/upload", {
      multipart: { file: note, mode: "reader", ...target },
    });
    expect(response.ok()).toBeTruthy();
    return await response.json();
  };
  const shared = await add({ projectId: project.id });
  const attached = await add({ chatId });
  const repeated = await add({ chatId });
  expect(attached.resourceId).toBe(shared.resourceId);
  expect(attached.deduplicated).toBe(true);
  expect(attached.alreadyAttached).toBe(false);
  expect(repeated.alreadyAttached).toBe(true);
  await page.goto(`/chat/${chatId}`);
  await chatPage.sendUserMessage("天文台观测");
  await expect(page.getByTestId("source-link")).toHaveCount(1);
  const lookup = page.waitForResponse(sourceURL);
  await page.getByTestId("source-link").click();
  const source = await lookup;
  expect(source.ok()).toBeTruthy();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "管理对话资料" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("指南.txt", { exact: true })).toHaveCount(2);
  await dialog.getByRole("button", { name: "移除 指南.txt" }).click();
  await dialog.getByRole("button", { name: "确认移除" }).click();
  await expect(dialog.getByText("指南.txt", { exact: true })).toHaveCount(1);
  expect((await page.request.get(source.url())).status()).toBe(200);
  expect((await page.request.get(shared.url)).status()).toBe(200);
  await page.request.delete(
    `/api/resources/${shared.resourceId}?collectionId=${shared.collectionId}`
  );
  expect((await page.request.get(source.url())).status()).toBe(404);
  expect((await page.request.get(shared.url)).status()).toBe(404);
});

test("select multiple files in a new chat and remove a duplicate before sending", async ({
  page,
  chatPage,
}) => {
  await chatPage.goto();
  const first = {
    name: "一.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("绣球花养护记录在第一册。"),
  };
  const second = {
    name: "二.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("金盏花养护记录在第二册。"),
  };
  const picker = page.locator('input[type="file"]').first();
  await picker.setInputFiles([first, second, first]);
  const previews = page.getByTestId("attachments-preview");
  await expect(previews.getByTestId("input-attachment-preview")).toHaveCount(2);
  await expect(previews.getByTestId("input-attachment-loader")).toHaveCount(0);
  await chatPage.sendUserMessage("金盏花");
  await expect(page.getByTestId("message-assistant").first()).toContainText(
    "第二册"
  );
  await picker.setInputFiles(second);
  await page.getByRole("button", { name: "取消附加 二.md" }).click();
  await chatPage.sendUserMessage("金盏花");
  await expect(page.getByTestId("message-assistant")).toHaveCount(2);
  await expect(page.getByTestId("message-assistant").last()).toContainText(
    "第二册"
  );
});

test("a guest cannot use cloud storage and parallel uploads respect one quota", async ({
  page,
  chatPage,
  baseURL,
}) => {
  test.skip(
    !baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname),
    "local database only"
  );
  test.setTimeout(80_000);
  await chatPage.goto();
  const chatId = randomUUID();
  const upload = (name: string, mimeType = "text/plain") =>
    page.request.post("/api/files/upload", {
      multipart: {
        chatId,
        file: { name, mimeType, buffer: Buffer.from(name) },
      },
    });
  expect((await upload("test.pdf", "application/pdf")).status()).toBe(403);
  for (let index = 0; index < 19; index++) {
    expect((await upload(`note-${index}.txt`)).ok()).toBe(true);
  }
  const pair = await Promise.all([upload("left.txt"), upload("right.txt")]);
  expect(pair.map((result) => result.status()).sort()).toEqual([200, 429]);
  const duplicate = await upload("note-0.txt");
  expect((await duplicate.json()).deduplicated).toBe(true);
});

test("reader accepts a question only, never tool decisions or a model connection", async ({
  page,
  chatPage,
}) => {
  await chatPage.goto();
  const message = {
    id: randomUUID(),
    role: "user",
    parts: [{ type: "text", text: "文档检索" }],
  };
  const payload = {
    id: randomUUID(),
    selectedChatModel: "terra/reader",
    message,
  };
  for (const data of [
    { ...payload, selectedChatModel: "connection/chat" },
    { ...payload, mode: "thinking" },
    {
      id: payload.id,
      selectedChatModel: payload.selectedChatModel,
      messages: [{ role: "assistant", id: randomUUID(), parts: [] }],
    },
  ]) {
    expect((await page.request.post("/api/reader", { data })).status()).toBe(
      400
    );
  }
  expect(
    (
      await page.request.post("/api/reader", {
        data: payload,
        headers: { "sec-fetch-site": "cross-site" },
      })
    ).status()
  ).toBe(403);
});
