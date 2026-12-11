import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function add(page: Page, name: string, price: string, period: "Weekly" | "Monthly" | "Yearly" = "Monthly") {
  await page.getByRole("button", { name: "Add subscription" }).click();
  const sheet = page.getByRole("dialog", { name: "Add subscription" });
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel(/Price each time/).fill(price);
  await sheet.getByRole("radio", { name: period }).check({ force: true });
  await sheet.getByRole("button", { name: "Save subscription" }).click();
  await expect(sheet).toHaveCount(0);
}

test.describe("subscriptions", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/subscriptions");
    await expect(page.getByRole("heading", { name: "Subscriptions", level: 1 })).toBeVisible();
  });

  test("a subscription needs a name and a price", async ({ page }) => {
    await page.getByRole("button", { name: "Add subscription" }).click();
    const sheet = page.getByRole("dialog", { name: "Add subscription" });
    await sheet.getByRole("button", { name: "Save subscription" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Give it a name");
    await sheet.getByLabel("Name").fill("Netflix");
    await sheet.getByRole("button", { name: "Save subscription" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Enter the price");
  });

  test("totals convert every period to a month and a year", async ({ page }) => {
    await add(page, "Netflix", "12");
    await add(page, "Insurance", "120", "Yearly");
    const total = page.getByRole("region", { name: "Total" });
    await expect(total).toContainText("€22.00 a month");
    await expect(total).toContainText("€264.00 a year");
    await expect(page.getByRole("list", { name: "Subscriptions" }).getByRole("listitem")).toHaveCount(2);
  });

  test("pausing removes it from the total; deleting can be undone", async ({ page }) => {
    await add(page, "Netflix", "12");
    await add(page, "Gym", "30");
    await page.getByRole("button", { name: /Gym/ }).click();
    await page.getByRole("dialog", { name: "Edit subscription" }).getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("region", { name: "Total" })).toContainText("€12.00 a month");
    await expect(page.getByRole("button", { name: /Gym/ })).toContainText("Paused");

    await page.getByRole("button", { name: /Netflix/ }).click();
    await page.getByRole("dialog", { name: "Edit subscription" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("button", { name: /Netflix/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: /Netflix/ })).toBeVisible();
  });
});

test("subscriptions survive a backup and restore", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }));
  await page.goto("/subscriptions");
  await add(page, "Netflix", "12");
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
  const file = info.outputPath("backup.json");
  await download.saveAs(file);
  await page.evaluate(async () => {
    for (const db of await indexedDB.databases()) if (db.name) indexedDB.deleteDatabase(db.name);
  });
  await page.reload();
  await page.locator('input[type="file"]').setInputFiles(file);
  const confirm = page.getByRole("group", { name: "Confirm restore" });
  await expect(confirm).toContainText("1 subscription");
  await confirm.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText(/^Restored /)).toBeVisible(); // the restore has finished
  await page.goto("/subscriptions");
  await expect(page.getByRole("button", { name: /Netflix/ })).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`subscriptions pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/subscriptions");
    await check("empty");
    await add(page, "Netflix", "12");
    await add(page, "Insurance", "120", "Yearly");
    await check("with items");
    await page.getByRole("button", { name: /Netflix/ }).click();
    await check("edit sheet");
  });
}

test("subscriptions fit a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/subscriptions");
  await add(page, "A fairly long subscription name here", "1234.56", "Weekly");
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
