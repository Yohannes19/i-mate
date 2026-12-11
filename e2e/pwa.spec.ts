import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { overflowers } from "./helpers";

test("the app is installable: manifest, icons and service worker are in place", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: "personalOS", display: "standalone", start_url: "/" });
  // An installable app needs 192 and 512 icons, and a maskable one for Android.
  const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}${i.purpose ? ":" + i.purpose : ""}`);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512", "512x512:maskable"]));
  for (const icon of manifest.icons) {
    expect((await request.get(icon.src)).ok(), `${icon.src} loads`).toBe(true);
  }
  const registered = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state;
  });
  // "activating" is the few milliseconds before "activated": a worker exists and runs.
  expect(["activating", "activated"]).toContain(registered);
});

test("after the first visit the whole app works with no network", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now the service worker controls the page
  await context.setOffline(true);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The offline banner (the page also has an empty live region for messages).
  await expect(page.getByText(/You’re offline/)).toBeVisible();

  // A deep link, opened directly while offline, still renders the app.
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Fitness" }).last().click();
  await expect(page.getByRole("heading", { name: "Fitness", level: 1 })).toBeVisible();
});

test("fonts are bundled, so the look survives offline", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
  });
  expect(loaded.join(",")).toMatch(/Barlow Condensed/);
});

for (const scheme of ["light", "dark"] as const) {
  test(`no accessibility violations on any screen, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of ["/", "/expenses", "/fitness", "/settings"]) {
      await page.goto(path);
      await page.waitForTimeout(200);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`),
        `${path} (${scheme})`,
      ).toEqual([]);
    }
  });
}

test("every screen fits a 320px phone without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/expenses", "/fitness", "/settings"]) {
    await page.goto(path);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${path} scrolls sideways: ${await overflowers(page)}`).toBeLessThanOrEqual(clientWidth);
  }
});
