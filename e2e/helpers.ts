import { expect, type Page } from "@playwright/test";

export async function addExpense(
  page: Page,
  { amount, category, note = "" }: { amount: string; category: string; note?: string },
) {
  await page.getByRole("button", { name: "Add expense" }).click();
  const sheet = page.getByRole("dialog", { name: "Add expense" });
  await sheet.getByLabel("Amount (€)").fill(amount);
  await sheet.getByRole("radio", { name: category }).check({ force: true });
  if (note) await sheet.getByLabel(/Note/).fill(note);
  await sheet.getByRole("button", { name: "Save expense" }).click();
  await expect(sheet).toHaveCount(0);
}

export async function startWorkout(page: Page, name = "") {
  await page.goto("/fitness");
  await page.getByRole("button", { name: "Start workout" }).click();
  const sheet = page.getByRole("dialog", { name: "Start workout" });
  if (name) await sheet.getByLabel(/Name/).fill(name);
  await sheet.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page).toHaveURL(/\/fitness\/workout\//);
}

export async function logSet(page: Page, exercise: string, weight: string, reps: string) {
  await page.getByLabel("Exercise").fill(exercise);
  await page.getByLabel("Weight (kg)").fill(weight);
  await page.getByLabel("Reps").fill(reps);
  await page.getByRole("button", { name: "Add set" }).click();
}
