import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function add(page: Page, name: string, perDay = 1, dose = "") {
  await page.getByRole("button", { name: "Add medication" }).click();
  const sheet = page.getByRole("dialog", { name: "Add medication" });
  await sheet.getByLabel("Name").fill(name);
  if (dose) await sheet.getByLabel(/Dose/).fill(dose);
  await sheet.getByRole("radio", { name: String(perDay), exact: true }).check({ force: true });
  await sheet.getByRole("button", { name: "Save medication" }).click();
  await expect(sheet).toHaveCount(0);
}

test.describe("medication", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/medication");
    await expect(page.getByRole("heading", { name: "Medication", level: 1 })).toBeVisible();
  });

  test("a medication needs a name", async ({ page }) => {
    await page.getByRole("button", { name: "Add medication" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save medication" }).click();
    await expect(page.getByRole("alert")).toContainText("Give it a name");
  });

  test("tick off doses through the day, and take one back", async ({ page }) => {
    await add(page, "Vitamin D", 2, "1000 IU");
    await expect(page.getByText("2 doses left today")).toBeVisible();
    await page.getByRole("button", { name: "Take Vitamin D" }).click();
    await expect(page.getByText("1 of 2 today")).toBeVisible();
    await expect(page.getByText("1 dose left today")).toBeVisible();
    await page.getByRole("button", { name: "Take Vitamin D" }).click();
    await expect(page.getByText("All done for today.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Take Vitamin D" })).toHaveCount(0);

    await page.getByRole("button", { name: "Undo last dose of Vitamin D" }).click();
    await expect(page.getByText("1 of 2 today")).toBeVisible();
  });

  test("the week summary counts doses", async ({ page }) => {
    await add(page, "Iron", 1);
    await page.getByRole("button", { name: "Take Iron" }).click();
    const week = page.getByRole("region", { name: "Last 7 days" });
    await expect(week).toContainText("100%");
    await expect(week).toContainText("1 of 1 doses taken");
  });

  test("paused medication has no Take button; deleting can be undone", async ({ page }) => {
    await add(page, "Iron");
    await page.getByRole("button", { name: /^Iron/ }).click();
    await page.getByRole("dialog", { name: "Edit medication" }).getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Take Iron" })).toHaveCount(0);
    await expect(page.getByText("Paused", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: /^Iron/ }).click();
    await page.getByRole("dialog", { name: "Edit medication" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("button", { name: /^Iron/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: /^Iron/ })).toBeVisible();
  });
});

test("medication and its history survive a backup and restore", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }));
  await page.goto("/medication");
  await add(page, "Iron");
  await page.getByRole("button", { name: "Take Iron" }).click();
  await expect(page.getByText("1 of 1 today")).toBeVisible(); // saved, before leaving the page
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
  await expect(confirm).toContainText("1 medication");
  await confirm.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText(/^Restored /)).toBeVisible(); // the restore has finished
  await page.goto("/medication");
  await expect(page.getByText("1 of 1 today")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  test(`medication passes axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/medication");
    await check("empty");
    await add(page, "Vitamin D", 2, "1000 IU");
    await add(page, "Iron");
    await page.getByRole("button", { name: "Take Iron" }).click();
    await check("with items");
    await page.getByRole("button", { name: /^Vitamin D/ }).click();
    await check("edit sheet");
  });
}

test("medication fits a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/medication");
  await add(page, "A fairly long medication name here", 4, "2 tablets of 500 mg each");
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
