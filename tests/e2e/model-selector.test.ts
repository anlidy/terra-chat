import { expect, type Page, test } from "@playwright/test";
import { MOCK_PROVIDERS } from "../mocks/models";
import { mockModelsAPI, mockModelsAPIEmpty } from "../mocks/routes";

function selector(page: Page) {
  return page.getByRole("main").getByTestId("model-selector-trigger");
}

test.describe("Model Selector", () => {
  test.describe("with models configured", () => {
    test.beforeEach(async ({ page }) => {
      await mockModelsAPI(page);
      const models = page.waitForResponse("**/api/settings/models");
      await page.goto("/");
      expect((await models).ok()).toBe(true);
    });

    test("displays the model selector trigger", async ({ page }) => {
      const trigger = selector(page);
      await expect(trigger).toBeVisible();
    });

    test("loading choices preserves the guest's selected reader", async ({
      page,
    }) => {
      await selector(page).click();
      const dialog = page.getByRole("dialog", { name: "选择模型" });
      await expect(dialog.getByText("Claude Sonnet")).toBeVisible();
      await expect(dialog.getByText("资料直查")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(selector(page)).toHaveText("资料直查");
    });

    test("opens dialog with search input on click", async ({ page }) => {
      await selector(page).click();
      await expect(page.getByPlaceholder("搜索模型")).toBeVisible();
    });

    test("shows provider groups", async ({ page }) => {
      await selector(page).click();

      for (const provider of MOCK_PROVIDERS) {
        await expect(
          page.getByRole("dialog").getByText(provider, { exact: true })
        ).toBeVisible();
      }
    });

    test("can search and filter models", async ({ page }) => {
      await selector(page).click();
      await page.getByPlaceholder("搜索模型").fill("Claude");

      await expect(page.getByText("Claude Haiku").first()).toBeVisible();
      await expect(page.getByText("Claude Sonnet").first()).toBeVisible();
      await expect(page.getByText("GPT-4o")).not.toBeVisible();
    });

    test("can select a different model", async ({ page }) => {
      await selector(page).click();
      await page.getByText("Claude Haiku").first().click();

      await expect(page.getByPlaceholder("搜索模型")).not.toBeVisible();

      await expect(selector(page)).toContainText("Claude Haiku");
    });

    test("closes dialog on Escape", async ({ page }) => {
      await selector(page).click();
      await expect(page.getByPlaceholder("搜索模型")).toBeVisible();

      await page.keyboard.press("Escape");

      await expect(page.getByPlaceholder("搜索模型")).not.toBeVisible();
    });
  });

  test.describe("when the endpoint returns an empty list", () => {
    test.beforeEach(async ({ page }) => {
      await mockModelsAPIEmpty(page);
      await page.goto("/");
      await expect(selector(page)).toHaveText("连接模型");
    });

    test("shows configure provider prompt", async ({ page }) => {
      const trigger = selector(page);
      await expect(trigger).toContainText("连接模型");
    });

    test("navigates to provider settings on click", async ({ page }) => {
      const trigger = selector(page);
      await trigger.click();
      await page.waitForURL("**/settings/providers");
      expect(page.url()).toContain("/settings/providers");
    });
  });
});
