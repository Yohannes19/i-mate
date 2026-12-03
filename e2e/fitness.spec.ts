import { expect, test } from "@playwright/test";
import { logSet, startWorkout } from "./helpers";

test("a workout: start it, log sets, see the totals", async ({ page }) => {
  await startWorkout(page, "Push");
  await expect(page.getByRole("heading", { name: "Push", level: 1 })).toBeVisible();

  await logSet(page, "Bench press", "60", "8");
  await logSet(page, "Bench press", "62.5", "6");
  const sets = page.getByRole("region", { name: "Sets" });
  await expect(sets.getByRole("heading", { name: "Bench press" })).toBeVisible();
  await expect(sets).toContainText("60 kg × 8");
  await expect(sets).toContainText("62.5 kg × 6");
  // Volume: 60x8 + 62.5x6 = 480 + 375 = 855 kg.
  await expect(page.getByText("855 kg")).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible(); // the rest timer is running
});

test("exercise names keep one spelling, so history stays together", async ({ page }) => {
  await startWorkout(page);
  await logSet(page, "Bench press", "60", "8");
  await logSet(page, "bench  PRESS", "60", "7");
  const groups = page.getByRole("region", { name: "Sets" }).getByRole("heading", { level: 2 });
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toHaveText("Bench press");
});

test("repeat last set and the steppers are quick", async ({ page }) => {
  await startWorkout(page);
  await logSet(page, "Squat", "100", "5");
  await page.getByRole("button", { name: "Repeat 100 kg × 5" }).click();
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("2");

  await page.getByRole("button", { name: "2.5 kg more" }).click();
  await expect(page.getByLabel("Weight (kg)")).toHaveValue("102.5");
  await page.getByRole("button", { name: "One rep less" }).click();
  await expect(page.getByLabel("Reps")).toHaveValue("4");
  await page.getByRole("button", { name: "Add set" }).click();
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("102.5 kg × 4");
});

test("it remembers what you did last time and suggests it", async ({ page }) => {
  await startWorkout(page, "Push");
  await logSet(page, "Bench press", "60", "8");
  await logSet(page, "Bench press", "60", "7");

  await startWorkout(page, "Push");
  await page.getByLabel("Exercise").fill("bench press");
  await expect(page.locator("p", { hasText: "Last time" })).toContainText("60 kg × 8, 60 kg × 7");
  // The fields suggest last time's numbers, so repeating it is a single tap.
  await expect(page.getByLabel("Weight (kg)")).toHaveAttribute("placeholder", "60");
  await expect(page.getByLabel("Reps")).toHaveAttribute("placeholder", "7");
});

test("missing numbers are explained, not silently saved", async ({ page }) => {
  await startWorkout(page);
  await page.getByLabel("Exercise").fill("Deadlift");
  await page.getByRole("button", { name: "Add set" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter the weight in kg");
  await page.getByLabel("Weight (kg)").fill("0");
  await page.getByRole("button", { name: "Add set" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter the number of reps");
});

test("deleting a set can be undone", async ({ page }) => {
  await startWorkout(page);
  await logSet(page, "Squat", "100", "5");
  await page.getByRole("button", { name: /Delete set 1 of Squat/ }).click();
  await expect(page.getByText("No sets yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("100 kg × 5");
});

test("deleting a whole workout can be undone, and brings its sets back", async ({ page }) => {
  await startWorkout(page, "Legs");
  await logSet(page, "Squat", "100", "5");
  await logSet(page, "Lunge", "20", "10");
  await page.getByRole("button", { name: "Delete workout" }).click();

  await expect(page).toHaveURL(/\/fitness$/);
  await expect(page.getByText("No workouts yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page).toHaveURL(/\/fitness\/workout\//);
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("100 kg × 5");
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("20 kg × 10");
});

test("history lists workouts with a summary, and opens them", async ({ page }) => {
  await startWorkout(page, "Pull");
  await logSet(page, "Row", "50", "10");
  await logSet(page, "Curl", "15", "12");
  await page.goto("/fitness");
  const history = page.getByRole("region", { name: "History" });
  await expect(history).toContainText("Pull");
  await expect(history).toContainText("2 exercises · 2 sets · 680 kg");
  await history.getByRole("link", { name: /Pull/ }).click();
  await expect(page.getByRole("heading", { name: "Pull", level: 1 })).toBeVisible();
});

test("progress shows a trend and flags a new record", async ({ page }) => {
  await startWorkout(page, "A");
  await logSet(page, "Bench press", "60", "8");
  await startWorkout(page, "B");
  await logSet(page, "Bench press", "65", "8");

  await page.goto("/fitness");
  const progress = page.getByRole("region", { name: "Progress" });
  await expect(progress).toContainText("Best set: 65 kg × 8");
  await expect(progress).toContainText("New record");
  await expect(progress.getByRole("img", { name: /estimated one-rep max rose from/ })).toBeVisible();
  await progress.getByText("Show the numbers").click();
  await expect(progress.getByRole("table")).toContainText("kg");
});

test("with one workout there is no trend yet, and it says so", async ({ page }) => {
  await startWorkout(page);
  await logSet(page, "Squat", "100", "5");
  await page.goto("/fitness");
  await expect(page.getByRole("region", { name: "Progress" })).toContainText("Log this exercise in another workout");
});

test("workouts survive a reload and work completely offline", async ({ page, context }) => {
  await startWorkout(page, "Push");
  await logSet(page, "Bench press", "60", "8");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("60 kg × 8");
  await logSet(page, "Bench press", "60", "7");
  await expect(page.getByRole("region", { name: "Sets" })).toContainText("60 kg × 7");
});

test("the home-screen shortcut opens the start form, and a missing workout is handled", async ({ page }) => {
  await page.goto("/fitness?new=1");
  await expect(page.getByRole("dialog", { name: "Start workout" })).toBeVisible();
  await expect(page).toHaveURL(/\/fitness$/);

  await page.goto("/fitness/workout/does-not-exist");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});

test("the home screen shows training at a glance", async ({ page }) => {
  await startWorkout(page, "Push");
  await logSet(page, "Bench press", "60", "8");
  await page.goto("/");
  const tile = page.getByRole("list", { name: "Modules" }).getByRole("link", { name: /Fitness/ });
  await expect(tile).toContainText("1 workout");
  await expect(tile).toContainText("Last: Push");
});
