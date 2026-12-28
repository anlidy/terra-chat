import { expect } from "@playwright/test";
import { test } from "../fixtures";

test.describe("Projects", () => {
  test("creates a project and a nested project chat", async ({ page }) => {
    await page.goto("/");

    await page
      .locator('[data-sidebar="sidebar"]')
      .getByTestId("sidebar-toggle-button")
      .click();
    await page.getByRole("button", { name: "新建项目" }).click();
    const projectName = `Atlas research ${Date.now()}`;
    await page.getByRole("textbox", { name: "项目名称" }).fill(projectName);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();

    await expect(page).toHaveURL(/\/projects\/[\w-]+/);
    await expect(
      page.getByRole("heading", { name: projectName })
    ).toBeVisible();
    await expect(page.getByText("这个项目还没有对话")).toBeVisible();

    await page.getByRole("button", { name: "开始第一次对话" }).click();
    await expect(page).toHaveURL(/\/chat\/[\w-]+/);
    await expect(
      page.locator("main").getByRole("link", { name: projectName })
    ).toBeVisible();
    await expect(
      page
        .locator("main")
        .getByRole("link", { name: projectName })
        .getByText("0 份可检索资料")
    ).toBeVisible();
  });
});
