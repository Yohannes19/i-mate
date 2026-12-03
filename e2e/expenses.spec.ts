import { expect, test } from "@playwright/test";
import { addExpense } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("/expenses");
  await expect(page.getByRole("heading", { name: "Expenses", level: 1 })).toBeVisible();
});

test("adding an expense updates the total, the breakdown and the receipt", async ({ page }) => {
  await expect(page.getByText("Nothing spent in")).toBeVisible(); // empty state first
  await addExpense(page, { amount: "12,50", category: "Food", note: "lunch" });

  await expect(page.getByText("Saved €12.50 · Food")).toBeVisible();
  const summary = page.getByRole("region", { name: "Month summary" });
  await expect(summary).toContainText("€12.50");
  await expect(summary).toContainText("1 expense");
  await expect(page.getByRole("region", { name: "By category" })).toContainText("100%");
  await expect(page.getByRole("region", { name: "Expenses" })).toContainText("lunch");
  await expect(page.getByRole("heading", { name: "Today", level: 3 })).toBeVisible();
});

test("an ambiguous amount is refused with a clear message and nothing is saved", async ({ page }) => {
  await page.getByRole("button", { name: "Add expense" }).click();
  const sheet = page.getByRole("dialog", { name: "Add expense" });
  await sheet.getByLabel("Amount (€)").fill("1,234");
  await sheet.getByRole("radio", { name: "Bills" }).check({ force: true });
  await sheet.getByRole("button", { name: "Save expense" }).click();

  await expect(sheet.getByRole("alert")).toContainText("Enter the amount like 12.50");
  await expect(sheet.getByLabel("Amount (€)")).toBeFocused();
  await expect(sheet.getByLabel("Amount (€)")).toHaveAttribute("aria-invalid", "true");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Nothing spent in")).toBeVisible();
});

test("a category is required", async ({ page }) => {
  await page.getByRole("button", { name: "Add expense" }).click();
  const sheet = page.getByRole("dialog", { name: "Add expense" });
  await sheet.getByLabel("Amount (€)").fill("5");
  await sheet.getByRole("button", { name: "Save expense" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Choose a category.");
});

test("tapping an expense edits it", async ({ page }) => {
  await addExpense(page, { amount: "10", category: "Food", note: "snack" });
  await page.getByRole("button", { name: /snack/ }).click();
  const sheet = page.getByRole("dialog", { name: "Edit expense" });
  await expect(sheet.getByLabel("Amount (€)")).toHaveValue("10.00");
  await sheet.getByLabel("Amount (€)").fill("14.80");
  await sheet.getByRole("radio", { name: "Fun" }).check({ force: true });
  await sheet.getByRole("button", { name: "Save changes" }).click();

  await expect(page.getByRole("region", { name: "Month summary" })).toContainText("€14.80");
  await expect(page.getByRole("region", { name: "Expenses" })).toContainText("Fun");
});

test("deleting is instant and Undo brings it back exactly", async ({ page }) => {
  await addExpense(page, { amount: "9.99", category: "Shopping", note: "socks" });
  await page.getByRole("button", { name: /socks/ }).click();
  await page.getByRole("dialog", { name: "Edit expense" }).getByRole("button", { name: "Delete" }).click();

  await expect(page.getByText("Deleted €9.99 · Shopping")).toBeVisible();
  await expect(page.getByText("Nothing spent in")).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "Month summary" })).toContainText("€9.99");
  await expect(page.getByRole("region", { name: "Expenses" })).toContainText("socks");
});

test("the undo message stays until dismissed (no timer to race)", async ({ page }) => {
  await addExpense(page, { amount: "3", category: "Food", note: "gum" });
  await page.getByRole("button", { name: /gum/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.waitForTimeout(8000);
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("a monthly budget shows what is left, and when you go over", async ({ page }) => {
  await page.getByRole("button", { name: "Set a monthly budget" }).click();
  const budget = page.getByRole("dialog", { name: "Monthly budget" });
  await budget.getByLabel("Budget per month (€)").fill("100");
  await budget.getByRole("button", { name: "Save budget" }).click();

  await addExpense(page, { amount: "40", category: "Food" });
  const summary = page.getByRole("region", { name: "Month summary" });
  await expect(summary).toContainText("€60.00 left of €100.00");

  await addExpense(page, { amount: "70", category: "Fun" });
  await expect(summary).toContainText("Over budget by €10.00");

  await summary.getByRole("button", { name: "Change budget" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove budget" }).click();
  await expect(summary.getByRole("button", { name: "Set a monthly budget" })).toBeVisible();
});

test("months can be browsed, but not into the future", async ({ page }) => {
  await addExpense(page, { amount: "5", category: "Food" });
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByText("Nothing spent in")).toBeVisible();
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("region", { name: "Month summary" })).toContainText("€5.00");
});

test("the home-screen shortcut opens the add form directly", async ({ page }) => {
  await page.goto("/expenses?new=1");
  await expect(page.getByRole("dialog", { name: "Add expense" })).toBeVisible();
  await expect(page).toHaveURL(/\/expenses$/); // the address is tidied afterwards
});

test("repeat purchases are one tap away", async ({ page }) => {
  await addExpense(page, { amount: "3.50", category: "Food", note: "coffee" });
  await page.getByRole("button", { name: "Add expense" }).click();
  const sheet = page.getByRole("dialog", { name: "Add expense" });
  await sheet.getByRole("button", { name: "coffee" }).click();
  await expect(sheet.getByLabel(/Note/)).toHaveValue("coffee");
  await expect(sheet.getByRole("radio", { name: "Food" })).toBeChecked();
});

test("expenses survive a reload and work completely offline", async ({ page, context }) => {
  await addExpense(page, { amount: "7.25", category: "Transport", note: "bus" });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // so the service worker controls the page
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("region", { name: "Month summary" })).toContainText("€7.25");

  // Adding works offline too: nothing here needs a network.
  await addExpense(page, { amount: "2", category: "Food", note: "tea" });
  await expect(page.getByRole("region", { name: "Month summary" })).toContainText("€9.25");
});

test("the home screen summarises the month", async ({ page }) => {
  await addExpense(page, { amount: "20", category: "Food" });
  await page.getByRole("link", { name: "Home" }).last().click();
  await expect(page.getByRole("list", { name: "Modules" }).getByRole("link", { name: /Expenses/ })).toContainText("€20.00");
});
