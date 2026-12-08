import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const day = (page: Page, name: string) => page.getByRole("list", { name: "Training days" }).getByRole("listitem").filter({ has: page.getByRole("heading", { name, level: 3 }) });

/** Only the next day shows its exercises; open any other day to read them. */
async function expand(page: Page, name: string) {
  await expect(day(page, name)).toBeVisible(); // a day that was just added may not be drawn yet
  const toggle = page.getByRole("button", { name: `Show exercises for ${name}` });
  if (await toggle.count()) await toggle.click();
  return day(page, name);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/fitness");
  await expect(page.getByRole("heading", { name: "Fitness", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Upper A", level: 3 })).toBeVisible();
});

test("the first visit shows a four-day plan, each day with its exercises", async ({ page }) => {
  const days = page.getByRole("list", { name: "Training days" }).getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(days.getByRole("heading", { level: 3 })).toHaveText(["Upper A", "Lower A", "Upper B", "Lower B"]);
  await expect(day(page, "Upper A")).toContainText("Bench press");
  await expect(day(page, "Upper A")).toContainText("4×8");
  await expect(day(page, "Lower A")).toContainText("5 exercises");
  await expect(page.getByText("0 of 4 workouts done")).toBeVisible();
  await expect(day(page, "Upper A")).toContainText("Next up");
});

test("only the next day shows its exercises; the others open on tap", async ({ page }) => {
  await expect(day(page, "Lower A")).not.toContainText("Squat");
  await expect(page.getByRole("button", { name: "Hide exercises for Upper A" })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Show exercises for Lower A" }).click();
  await expect(day(page, "Lower A")).toContainText("Squat");
  await page.getByRole("button", { name: "Hide exercises for Lower A" }).click();
  await expect(day(page, "Lower A")).not.toContainText("Squat");
  // Start and Edit stay reachable without opening anything.
  await expect(page.getByRole("button", { name: "Start Lower B" })).toBeVisible();
});

test("starting a day opens a workout with the plan's exercises as a checklist", async ({ page }) => {
  await page.getByRole("button", { name: "Start Upper A" }).click();
  await expect(page).toHaveURL(/\/fitness\/workout\//);
  await expect(page.getByRole("heading", { name: "Upper A", level: 1 })).toBeVisible();

  const plan = page.getByRole("region", { name: "Workout plan" });
  await expect(plan.getByRole("button")).toHaveCount(6);
  await expect(plan).toContainText("Bench press");
  await expect(plan).toContainText("0 of 4");

  // Tapping an exercise fills the form: name and the planned reps.
  await plan.getByRole("button", { name: /Bench press/ }).click();
  await expect(page.getByLabel("Exercise")).toHaveValue("Bench press");
  await expect(page.getByLabel("Reps")).toHaveValue("8");
  await expect(plan.getByRole("button", { name: /Bench press/ })).toHaveAttribute("aria-pressed", "true");

  // Logging sets moves the count, and completing them marks the exercise done.
  for (let i = 1; i <= 4; i++) {
    await page.getByLabel("Weight (kg)").fill("60");
    await page.getByLabel("Reps").fill("8");
    await page.getByRole("button", { name: "Add set" }).click();
    if (i < 4) await expect(plan.getByRole("button", { name: /Bench press/ })).toContainText(`${i} of 4`);
  }
  await expect(plan.getByRole("button", { name: /Bench press/ })).toContainText("Done");
  await expect(plan.getByRole("button", { name: /Barbell row/ })).toContainText("0 of 4"); // others untouched
});

test("a started day counts toward the week and the next day moves on", async ({ page }) => {
  await page.getByRole("button", { name: "Start Upper A" }).click();
  await expect(page).toHaveURL(/\/fitness\/workout\//); // wait until the workout exists
  await page.goto("/fitness");
  await expect(page.getByText("1 of 4 workouts done")).toBeVisible();
  await expect(day(page, "Upper A")).toContainText("Done Today");
  await expect(day(page, "Upper A")).not.toContainText("Next up");
  await expect(day(page, "Lower A")).toContainText("Next up");
  await expect(day(page, "Upper A").getByRole("button", { name: "Start Upper A" })).toHaveText("Do it again");
});

test("a workout that is not in the plan does not count toward it", async ({ page }) => {
  await page.getByRole("button", { name: "Start workout" }).click();
  await page.getByRole("dialog", { name: "Start workout" }).getByLabel(/Name/).fill("Extra arms");
  await page.getByRole("dialog", { name: "Start workout" }).getByRole("button", { name: "Start", exact: true }).click();
  await page.goto("/fitness");
  await expect(page.getByText("0 of 4 workouts done")).toBeVisible();
});

test("a day can be edited, with a clear message on the line that is wrong", async ({ page }) => {
  await page.getByRole("button", { name: "Edit Lower A" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit training day" });
  await expect(sheet.getByLabel("Exercises")).toHaveValue(/Squat 4x8\nRomanian deadlift 3x10/);

  await sheet.getByLabel("Exercises").fill("Squat 5x5\nLeg press");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet.getByRole("alert")).toHaveText('Line 2: write it like "Bench press 4x8".');

  await sheet.getByLabel("Name").fill("Legs");
  await sheet.getByLabel("Exercises").fill("Squat 5x5\nLeg press 3x12");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toHaveCount(0);
  await expand(page, "Legs");
  await expect(day(page, "Legs")).toContainText("Squat");
  await expect(day(page, "Legs")).toContainText("5×5");
  await expect(day(page, "Legs")).not.toContainText("Romanian deadlift");
});

test("deleting a day can be undone", async ({ page }) => {
  await page.getByRole("button", { name: "Edit Lower B" }).click();
  await page.getByRole("dialog", { name: "Edit training day" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText('Deleted "Lower B"')).toBeVisible();
  await expect(page.getByText("0 of 3 workouts done")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("0 of 4 workouts done")).toBeVisible();
  await expand(page, "Lower B");
  await expect(day(page, "Lower B")).toContainText("Deadlift");
});

test("a day can be added; the starter plan is not brought back after deleting everything", async ({ page }) => {
  await page.getByRole("button", { name: "Add a training day" }).click();
  const sheet = page.getByRole("dialog", { name: "New training day" });
  await sheet.getByRole("button", { name: "Add day" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Give the day a name.");
  await sheet.getByLabel("Name").fill("Cardio");
  await sheet.getByLabel("Exercises").fill("Rowing 1x30");
  await sheet.getByRole("button", { name: "Add day" }).click();
  await expand(page, "Cardio");
  await expect(day(page, "Cardio")).toContainText("1×30");

  for (const name of ["Upper A", "Lower A", "Upper B", "Lower B", "Cardio"]) {
    await page.getByRole("button", { name: `Edit ${name}` }).click();
    await page.getByRole("dialog", { name: "Edit training day" }).getByRole("button", { name: "Delete" }).click();
  }
  await expect(page.getByText(/No training days yet/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/No training days yet/)).toBeVisible(); // still empty: the starter isn't re-added
});

test("resetting to the starter plan replaces edits, and Undo brings them back", async ({ page }) => {
  await page.getByRole("button", { name: "Edit Upper A" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit training day" });
  await sheet.getByLabel("Name").fill("Mine");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(day(page, "Mine")).toBeVisible();

  await page.getByRole("button", { name: "Reset to the starter plan" }).click();
  await expect(day(page, "Upper A")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mine", level: 3 })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(day(page, "Mine")).toBeVisible();
});

test("the plan survives a reload and the Brain can see this week's progress", async ({ page }) => {
  await page.getByRole("button", { name: "Start Upper A" }).click();
  await expect(page).toHaveURL(/\/fitness\/workout\//);
  await page.reload();
  await page.goto("/brain");
  await page.getByRole("button", { name: "Give me an overview of today" }).click();
  await expect(page.getByRole("log", { name: "Conversation" })).toContainText('The weekly plan has 4 training days; 1 done this week, next up is "Lower A".');
});

for (const scheme of ["light", "dark"] as const) {
  test(`the plan screens pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await check("fitness with the plan");
    await page.getByRole("button", { name: "Edit Upper A" }).click();
    await check("edit day sheet");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Start Upper A" }).click();
    await page.getByRole("region", { name: "Workout plan" }).getByRole("button", { name: /Bench press/ }).click();
    await check("workout with the plan checklist");
  });
}

test("the plan fits a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const fits = async (label: string) => {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth, `${label} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
  };
  await fits("fitness");
  await page.getByRole("button", { name: "Edit Upper B" }).click();
  await fits("edit sheet");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Start Upper B" }).click();
  await fits("workout");
});
