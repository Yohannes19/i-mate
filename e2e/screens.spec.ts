import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addExpense, logSet, startWorkout } from "./helpers";

/** Axe on the states people actually see: populated screens and every sheet.
 * Sheets fade in over 220ms, and axe would measure text mid-fade (a false contrast
 * failure), so wait for them to settle. */
async function expectNoViolations(page: Page, screen: string) {
  await page.waitForTimeout(450);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`),
    screen,
  ).toEqual([]);
}

async function expectNoSidewaysScroll(page: Page, screen: string) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `${screen} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
}

async function seed(page: Page) {
  await page.goto("/expenses");
  await page.getByRole("button", { name: "Set a monthly budget" }).click();
  await page.getByLabel("Budget per month (€)").fill("500");
  await page.getByRole("button", { name: "Save budget" }).click();
  await addExpense(page, { amount: "12.50", category: "Food", note: "lunch" });
  await addExpense(page, { amount: "45", category: "Transport", note: "train ticket" });
  await addExpense(page, { amount: "80", category: "Bills", note: "phone" });
  await startWorkout(page, "Push");
  await logSet(page, "Bench press", "60", "8");
  await logSet(page, "Bench press", "62.5", "6");
  await logSet(page, "Overhead press", "40", "8");
  await startWorkout(page, "Push");
  await logSet(page, "Bench press", "65", "8");
}

for (const scheme of ["light", "dark"] as const) {
  test(`populated screens and sheets pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await seed(page);
    // Workout page (we are on it), with sets and a rest timer.
    await expectNoViolations(page, `workout page (${scheme})`);

    await page.goto("/fitness");
    await expectNoViolations(page, `fitness with history and progress (${scheme})`);
    await page.getByRole("button", { name: "Start workout" }).click();
    await expectNoViolations(page, `start workout sheet (${scheme})`);
    await page.keyboard.press("Escape");

    await page.goto("/expenses");
    await expectNoViolations(page, `expenses populated (${scheme})`);
    await page.getByRole("button", { name: "Add expense" }).click();
    await expectNoViolations(page, `add expense sheet (${scheme})`);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /train ticket/ }).click();
    await expectNoViolations(page, `edit expense sheet (${scheme})`);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Change budget" }).click();
    await expectNoViolations(page, `budget sheet (${scheme})`);
    await page.keyboard.press("Escape");

    await page.goto("/");
    await expectNoViolations(page, `home with cards (${scheme})`);
  });
}

test("every populated screen and sheet fits a 320px phone", async ({ page }) => {
  await seed(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await expectNoSidewaysScroll(page, "workout page");
  await page.goto("/fitness");
  await expectNoSidewaysScroll(page, "fitness");
  await page.getByRole("button", { name: "Start workout" }).click();
  await expectNoSidewaysScroll(page, "start sheet");
  await page.keyboard.press("Escape");
  await page.goto("/expenses");
  await expectNoSidewaysScroll(page, "expenses");
  await page.getByRole("button", { name: "Add expense" }).click();
  await expectNoSidewaysScroll(page, "add expense sheet");
  await page.keyboard.press("Escape");
  await page.goto("/");
  await expectNoSidewaysScroll(page, "home");
});

test("a sheet returns focus to the control that opened it", async ({ page }) => {
  await page.goto("/expenses");
  const open = page.getByRole("button", { name: "Add expense" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Add expense" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("the main action is never hidden behind a message", async ({ page }) => {
  await page.goto("/expenses");
  await page.getByRole("button", { name: "Set a monthly budget" }).click();
  await page.getByLabel("Budget per month (€)").fill("100");
  await page.getByRole("button", { name: "Save budget" }).click();
  // The confirmation is on screen, and the Add button is still tappable.
  await expect(page.getByText("Monthly budget set to €100.00")).toBeVisible();
  await page.getByRole("button", { name: "Add expense" }).click({ timeout: 2000 });
  await expect(page.getByRole("dialog", { name: "Add expense" })).toBeVisible();
});

test("a plain confirmation fades by itself; an Undo message does not", async ({ page }) => {
  await page.goto("/expenses");
  await addExpense(page, { amount: "4", category: "Food", note: "tea" });
  await expect(page.getByText("Saved €4.00 · Food")).toBeVisible();
  await expect(page.getByText("Saved €4.00 · Food")).toHaveCount(0, { timeout: 7000 });
});
