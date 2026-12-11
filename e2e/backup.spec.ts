import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { addExpense, logSet, startWorkout } from "./helpers";

// The browser's share sheet would hang a headless test, so make the app use its
// plain file-download path instead (which is also what a laptop gets).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
  });
});

test("a backup can be saved and restored, bringing everything back", async ({ page }, info) => {
  await page.goto("/expenses");
  await page.getByRole("button", { name: "Set a monthly budget" }).click();
  await page.getByLabel("Budget per month (€)").fill("250");
  await page.getByRole("button", { name: "Save budget" }).click();
  await addExpense(page, { amount: "8.40", category: "Food", note: "bagel" });
  await startWorkout(page, "Legs");
  await logSet(page, "Squat", "100", "5");

  await page.goto("/settings");
  await expect(page.getByText(/Stored on this device/)).toContainText("1 expenses");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save a backup" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^personalos-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = info.outputPath("backup.json");
  await download.saveAs(file);
  const saved = JSON.parse(await readFile(file, "utf8"));
  expect(saved).toMatchObject({ app: "personalos", version: 1 });
  expect(saved.expenses).toHaveLength(1);
  expect(saved.sets).toHaveLength(1);
  expect(saved.settings).toEqual(expect.arrayContaining([{ key: "monthlyBudgetCents", value: 25000 }]));
  expect(saved.planDays).toHaveLength(4); // the weekly plan is part of the backup

  // Wipe the device: delete the expense and the workout.
  await page.goto("/expenses");
  await page.getByRole("button", { name: /bagel/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.goto("/fitness");
  await page.getByRole("link", { name: /Legs/ }).click();
  await page.getByRole("button", { name: "Delete workout" }).click();
  await page.goto("/settings");
  await expect(page.getByText(/Stored on this device/)).toContainText("0 expenses");

  // Restore: choosing the file asks first, and only then replaces.
  await page.locator('input[type="file"]').setInputFiles(file);
  const confirm = page.getByRole("group", { name: "Confirm restore" });
  await expect(confirm).toContainText("1 expense, 1 workout");
  await expect(confirm.getByRole("button", { name: "Keep my data" })).toBeFocused(); // safe choice first
  await confirm.getByRole("button", { name: "Replace everything" }).click();
  await expect(page.getByText(/^Restored /)).toBeVisible(); // the restore has finished
  await expect(page.getByText("Restored 1 expense, 1 workout, 4 plan days.")).toBeVisible();

  await page.goto("/expenses");
  await expect(page.getByRole("region", { name: "Expenses" })).toContainText("bagel");
  await expect(page.getByRole("region", { name: "Month summary" })).toContainText("€241.60 left of €250.00");
});

test("a corrupt or foreign file is refused and changes nothing", async ({ page }, info) => {
  await page.goto("/expenses");
  await addExpense(page, { amount: "5", category: "Food", note: "keep me" });

  const bad = info.outputPath("bad.json");
  await writeFile(bad, JSON.stringify({ app: "personalos", version: 1, expenses: [{ id: "x", amountCents: 3.5 }], workouts: [], sets: [] }));
  await page.goto("/settings");
  await page.locator('input[type="file"]').setInputFiles(bad);
  await expect(page.getByRole("alert")).toContainText("isn't a valid backup");
  await expect(page.getByRole("group", { name: "Confirm restore" })).toHaveCount(0);

  const notJson = info.outputPath("notes.json");
  await writeFile(notJson, "this is not json");
  await page.locator('input[type="file"]').setInputFiles(notJson);
  await expect(page.getByRole("alert")).toContainText("isn't a personalOS backup");

  await page.goto("/expenses");
  await expect(page.getByRole("region", { name: "Expenses" })).toContainText("keep me");
});
