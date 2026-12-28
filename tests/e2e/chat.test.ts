import { expect } from "@playwright/test";
import { test } from "../fixtures";

test.describe("Chat Page", () => {
  test.beforeEach(async ({ chatPage }) => {
    await chatPage.goto();
  });

  test("home page loads with input field", async ({ chatPage }) => {
    await expect(chatPage.getInput()).toBeVisible();
  });

  test("can type in the input field", async ({ chatPage }) => {
    await chatPage.typeMessage("Hello world");
    await expect(chatPage.getInput()).toHaveValue("Hello world");
  });

  test("submit button is visible", async ({ chatPage }) => {
    await expect(chatPage.getSendButton()).toBeVisible();
  });

  test("suggested actions are visible on empty chat", async ({ page }) => {
    const examples = page.getByRole("main").getByTestId("suggested-actions");
    await expect(examples).toBeVisible();
    await expect(examples.getByRole("button")).toHaveCount(3);
    await expect(examples).toContainText("向量检索超时了怎么办？");
  });

  test("input clears after sending", async ({ chatPage, page }) => {
    await chatPage.typeMessage("Test message");
    await chatPage.sendMessage();
    await expect(chatPage.getInput()).toHaveValue("");
    await expect(page.getByTestId("message-assistant")).toBeVisible();
    await expect(chatPage.getSendButton()).toBeVisible();
  });

  test("input supports multiline text", async ({ chatPage }) => {
    const multiline = "Line 1\nLine 2\nLine 3";
    await chatPage.typeMessage(multiline);
    await expect(chatPage.getInput()).toHaveValue(multiline);
  });
});
