import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { FakeServer, TOKEN } from "./fakeServer";
import { seed } from "./helpers";

async function signedIn(page: import("@playwright/test").Page, server: FakeServer) {
  await server.install(page.context());
  await page.goto("/");
  await seed(page, "settings", [{ key: "apiToken", value: TOKEN }]);
}

test("an admin sees the accounts and AI numbers", async ({ page }) => {
  const server = new FakeServer();
  server.admin = true;
  await signedIn(page, server);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin", level: 1 })).toBeVisible();
  const accounts = page.getByRole("region", { name: "Accounts" });
  await expect(accounts.getByText("New this week")).toBeVisible();
  await expect(page.getByText("12 model calls today")).toBeVisible();
  await expect(page.getByRole("table")).toContainText("2026-12-06");
  await expect(page.getByRole("list").filter({ hasText: "friend@example.test" })).toContainText("4");
});

test("someone who is not an admin is told it isn't available", async ({ page }) => {
  const server = new FakeServer();
  await signedIn(page, server);
  await page.goto("/admin");
  await expect(page.getByText("This page isn’t available for your account.")).toBeVisible();
  await expect(page.getByText("model calls today")).toHaveCount(0);
});

test("signed out, it points to Settings", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "Sign in from Settings" })).toBeVisible();
});

test("the admin page passes axe and fits a 320px phone", async ({ page }) => {
  const server = new FakeServer();
  server.admin = true;
  await signedIn(page, server);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/admin");
    await expect(page.getByText("12 model calls today")).toBeVisible();
    await page.waitForTimeout(450);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`), scheme).toEqual([]);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
