import { expect, test } from "@playwright/test";

test.describe("Authentication Pages", () => {
  test("link checks do not start a guest session", async ({ request }) => {
    const head = await request.head("/", { maxRedirects: 0 });
    expect(head.status()).toBe(200);
    expect(head.headers()["set-cookie"]).toBeUndefined();
  });

  test("a missing cookie stops at a public preview, then a browser can enter chat", async ({
    request,
    page,
  }) => {
    const home = await request.get("/", { maxRedirects: 0 });
    expect(home.status()).toBe(307);
    const location = new URL(home.headers().location, home.url());
    expect(location.pathname).toBe("/api/auth/guest");
    // The separate browser context does not have the probe from the first hop.
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto(location.href);
    await expect(page).toHaveURL(/\/welcome$/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      "content",
      "Terra Chat · 文档问答"
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /opengraph-image/
    );
    await expect(page.getByLabel("示例问答")).toContainText("全文检索");
    await expect(page.getByText(/允许本站使用 Cookie/)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBeTruthy();
    const state = await page.context().cookies();
    expect(state.some(({ name }) => name.includes("session-token"))).toBe(
      false
    );
    await page.getByRole("button", { name: "打开对话" }).click();
    await expect(page.getByTestId("suggested-actions").first()).toBeVisible();
  });

  test("login page renders correctly", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
    await expect(page.getByLabel("密码")).toBeVisible();
    await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
    await expect(page.getByText("还没有账号？")).toBeVisible();
  });

  test("register page renders correctly", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
    await expect(page.getByLabel("密码")).toBeVisible();
    await expect(page.getByRole("button", { name: "注册" })).toBeVisible();
    await expect(page.getByText("已有账号？")).toBeVisible();
  });

  test("can navigate from login to register", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: "注册" }).click();
    await expect(page).toHaveURL("/register");
  });

  test("can navigate from register to login", async ({ page }) => {
    await page.goto("/register");
    await page.getByRole("link", { name: "登录" }).click();
    await expect(page).toHaveURL("/login");
  });
});
