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
  // Wait until the set is really saved and shown: a test that moves on at once (opens another page, saves a
  // backup) can otherwise run before the write lands, which only shows up on a slower machine.
  const sets = page.getByRole("region", { name: "Sets" }).getByRole("listitem");
  const before = await sets.count();
  await page.getByRole("button", { name: "Add set" }).click();
  await expect(sets).toHaveCount(before + 1);
}

/** Write rows straight into IndexedDB, for set-ups too slow to click through. */
export async function seed(page: Page, store: string, rows: unknown[]) {
  // A freshly deployed app can reload itself once (the service worker updating), which
  // would cut this call off mid-way; writing the same rows again is harmless, so retry.
  for (let attempt = 1; ; attempt++) {
    try {
      return await writeRows(page, store, rows);
    } catch (error) {
      if (attempt >= 3 || !/context was destroyed|navigation/i.test(String(error))) throw error;
      await page.waitForLoadState("load");
    }
  }
}

async function writeRows(page: Page, store: string, rows: unknown[]) {
  await page.evaluate(
    async ([name, items]) => {
      // Wait until the app has created the finished database (Dexie stores version 5 as 50):
      // opening it too early would create an empty one with no tables.
      for (let i = 0; i < 100; i++) {
        const found = (await indexedDB.databases()).find((d) => d.name === "personalos");
        if (found && (found.version ?? 0) >= 50) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("personalos");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const database = open.result;
          const tx = database.transaction(name as string, "readwrite");
          for (const row of items as unknown[]) tx.objectStore(name as string).put(row);
          tx.oncomplete = () => (database.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    [store, rows] as const,
  );
}

/** Which elements stick out past the right edge of the screen, for a readable failure message. */
export async function overflowers(page: Page): Promise<string> {
  return page.evaluate(() => {
    const limit = document.documentElement.clientWidth;
    return [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > limit + 0.5)
      .slice(0, 6)
      .map((el) => `<${el.tagName.toLowerCase()} class="${String(el.getAttribute("class") ?? "").slice(0, 70)}"> right=${Math.round(el.getBoundingClientRect().right)} text="${(el.textContent ?? "").trim().slice(0, 30)}"`)
      .join(" | ");
  });
}
