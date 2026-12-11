import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("journal", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/journal");
    await expect(page.getByRole("heading", { name: "Journal", level: 1 })).toBeVisible();
  });

  test("an entry needs a mood", async ({ page }) => {
    await page.getByLabel(/Notes/).fill("just words");
    await page.getByRole("button", { name: "Save entry" }).click();
    await expect(page.getByRole("alert")).toHaveText("Choose how the day was.");
  });

  test("write today's entry, then change it", async ({ page }) => {
    const today = page.getByRole("region", { name: "Today" });
    await today.getByRole("radio", { name: "Good" }).check({ force: true });
    await today.getByLabel(/Notes/).fill("Shipped the reminders.");
    await today.getByRole("button", { name: "Save entry" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await expect(today.getByRole("button", { name: "Update entry" })).toBeVisible();
    await expect(page.getByText("1-day writing streak")).toBeVisible();

    await today.getByRole("radio", { name: "Great" }).check({ force: true });
    await today.getByRole("button", { name: "Update entry" }).click();
    await expect(page.getByRole("region", { name: "Mood, last 14 days" })).toContainText("Great");
  });

  test("the mood chart is readable without seeing it", async ({ page }) => {
    const today = page.getByRole("region", { name: "Today" });
    await today.getByRole("radio", { name: "Low" }).check({ force: true });
    await today.getByRole("button", { name: "Save entry" }).click();
    const chart = page.getByRole("region", { name: "Mood, last 14 days" });
    await expect(chart.getByText("Today: Low, 2 of 5")).toBeAttached();
    await expect(chart.getByText(/no entry/).first()).toBeAttached();
  });

  test("the home shortcut puts the cursor in the notes", async ({ page }) => {
    await page.goto("/journal?new=1");
    await expect(page.getByLabel(/Notes/)).toBeFocused();
    await expect(page).toHaveURL(/\/journal$/);
  });
});


test("a backup carries the journal and restores it", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }));
  await page.goto("/journal");
  const today = page.getByRole("region", { name: "Today" });
  await today.getByRole("radio", { name: "Okay" }).check({ force: true });
  await today.getByLabel(/Notes/).fill("Backed up entry");
  await today.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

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
  await expect(confirm).toContainText("1 journal entry");
  await confirm.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText(/^Restored /)).toBeVisible(); // the restore has finished

  await page.goto("/journal");
  await expect(page.getByRole("region", { name: "Today" }).getByRole("radio", { name: "Okay" })).toBeChecked();
});

for (const scheme of ["light", "dark"] as const) {
  test(`the journal passes axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/journal");
    await check("journal empty");
    const today = page.getByRole("region", { name: "Today" });
    await today.getByRole("radio", { name: "Good" }).check({ force: true });
    await today.getByLabel(/Notes/).fill("A fine day.");
    await today.getByRole("button", { name: "Save entry" }).click();
    await check("journal with an entry and a chart");
  });
}

test("the journal fits a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/journal");
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
