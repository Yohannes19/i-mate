import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function addHabit(page: Page, name: string) {
  await page.getByRole("button", { name: "Add habit" }).click();
  const sheet = page.getByRole("dialog", { name: "New habit" });
  await sheet.getByLabel("Habit").fill(name);
  await sheet.getByRole("button", { name: "Add habit" }).click();
  await expect(sheet).toHaveCount(0);
}

async function addTask(page: Page, title: string) {
  await page.getByLabel("New task").fill(title);
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^(High · )?${title}`) })).toBeVisible();
}

test.describe("habits", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/habits");
    await expect(page.getByRole("heading", { name: "Habits", level: 1 })).toBeVisible();
  });

  test("an empty list says what to do", async ({ page }) => {
    await expect(page.getByText("No habits yet")).toBeVisible();
  });

  test("tick today, then yesterday, and the streak grows", async ({ page }) => {
    await addHabit(page, "Read");
    const card = page.getByRole("list", { name: "Habits" }).getByRole("listitem").first();
    await expect(card).toContainText("No streak yet");

    await card.getByRole("button", { name: "Done today: Read" }).click();
    await expect(card.getByRole("button", { name: "Done today: Read" })).toHaveAttribute("aria-pressed", "true");
    await expect(card).toContainText("1-day streak");

    await card.getByRole("button", { name: "Read: Yesterday" }).click();
    await expect(card).toContainText("2-day streak");
    await expect(card).toContainText("2 of 7 this week");

    await card.getByRole("button", { name: "Done today: Read" }).click(); // un-tick
    await expect(card).toContainText("1-day streak"); // yesterday still counts: today isn't over
  });

  test("a duplicate name is refused plainly", async ({ page }) => {
    await addHabit(page, "Walk");
    await page.getByRole("button", { name: "Add habit" }).click();
    const sheet = page.getByRole("dialog", { name: "New habit" });
    await sheet.getByLabel("Habit").fill("walk");
    await sheet.getByRole("button", { name: "Add habit" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("You already track a habit with that name.");
  });

  test("deleting says what is lost, and Undo restores the history", async ({ page }) => {
    await addHabit(page, "Stretch");
    await page.getByRole("button", { name: "Done today: Stretch" }).click();
    await page.getByRole("button", { name: /^Stretch/ }).first().click();
    await page.getByRole("dialog", { name: "Edit habit" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText('Deleted "Stretch" and its 1 day of history')).toBeVisible();
    await expect(page.getByText("No habits yet")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: "Done today: Stretch" })).toHaveAttribute("aria-pressed", "true");
  });

  test("it can set a daily reminder that links back to the habit", async ({ page }) => {
    await addHabit(page, "Meditate");
    await page.getByRole("button", { name: "Remind me every day" }).click();
    const sheet = page.getByRole("dialog", { name: "New reminder" });
    await expect(sheet.getByLabel("Remind me to")).toHaveValue("Meditate");
    await expect(sheet.getByLabel("Repeat")).toHaveValue("daily");
    await expect(sheet).toContainText("Linked to: Meditate");
    await sheet.getByRole("button", { name: "Set reminder" }).click();
    await page.goto("/reminders");
    await expect(page.getByRole("link", { name: "About: Meditate" })).toBeVisible();
  });
});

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

    await page.goto("/");
    await expect(page.getByRole("list", { name: "Modules" }).getByRole("link", { name: /Journal/ })).toContainText("Today: Great");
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

test.describe("tasks", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  });

  test("add several quickly; a blank one is refused", async ({ page }) => {
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("alert")).toHaveText("Give the task a title.");
    await addTask(page, "Buy milk");
    await addTask(page, "Call dentist");
    await expect(page.getByRole("region", { name: "Someday" }).getByRole("listitem")).toHaveCount(2);
  });

  test("done moves to Done, Undo brings it back, and finished tasks can be cleared (and restored)", async ({ page }) => {
    await addTask(page, "Water plants");
    await page.getByRole("button", { name: 'Mark "Water plants" as done' }).click();
    await expect(page.getByText("Done: Water plants")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: /^Water plants/ })).toBeVisible();

    await page.getByRole("button", { name: 'Mark "Water plants" as done' }).click();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page.getByText("Done (1)").click();
    await page.getByRole("button", { name: "Clear finished tasks" }).click();
    await expect(page.getByText("Cleared 1 finished task")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Done (1)")).toBeVisible();
  });

  test("a due date and priority put it in the right place", async ({ page }) => {
    await addTask(page, "Send invoice");
    await page.getByRole("button", { name: /^Send invoice/ }).click();
    const sheet = page.getByRole("dialog", { name: "Edit task" });
    await sheet.getByRole("button", { name: "Today" }).click();
    await sheet.getByRole("radio", { name: "High" }).check({ force: true });
    await sheet.getByRole("button", { name: "Save changes" }).click();

    const today = page.getByRole("region", { name: "Today" });
    await expect(today).toContainText("High · Send invoice");
    await expect(today).toContainText("Due today");
  });

  test("a task can create a linked reminder, which links back", async ({ page }) => {
    await addTask(page, "Renew passport");
    await page.getByRole("button", { name: /^Renew passport/ }).click();
    await page.getByRole("dialog", { name: "Edit task" }).getByRole("button", { name: "Remind me about this" }).click();
    const reminder = page.getByRole("dialog", { name: "New reminder" });
    await expect(reminder.getByLabel("Remind me to")).toHaveValue("Renew passport");
    await reminder.getByRole("button", { name: "Set reminder" }).click();
    await page.goto("/reminders");
    await page.getByRole("link", { name: "About: Renew passport" }).click();
    await expect(page).toHaveURL(/\/tasks$/);
  });

  test("the home tile counts what is open", async ({ page }) => {
    await addTask(page, "One");
    await addTask(page, "Two");
    await page.goto("/");
    await expect(page.getByRole("list", { name: "Modules" }).getByRole("link", { name: /Tasks/ })).toContainText("2 open");
  });

  test("the home shortcut puts the cursor in the add field", async ({ page }) => {
    await page.goto("/tasks?new=1");
    await expect(page.getByLabel("New task")).toBeFocused();
  });
});

test("backup and restore carry habits, journal and tasks", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }));
  await page.goto("/habits");
  await addHabit(page, "Backed up habit");
  await page.getByRole("button", { name: "Done today: Backed up habit" }).click();
  await page.goto("/tasks");
  await addTask(page, "Backed up task");
  await page.goto("/journal");
  const today = page.getByRole("region", { name: "Today" });
  await today.getByRole("radio", { name: "Okay" }).check({ force: true });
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
  await expect(confirm).toContainText("1 habit");
  await expect(confirm).toContainText("1 journal entry");
  await expect(confirm).toContainText("1 task");
  await confirm.getByRole("button", { name: "Replace everything" }).click();

  await page.goto("/habits");
  await expect(page.getByRole("button", { name: "Done today: Backed up habit" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/tasks");
  await expect(page.getByRole("button", { name: /^Backed up task/ })).toBeVisible();
  await page.goto("/journal");
  await expect(page.getByRole("region", { name: "Today" }).getByRole("radio", { name: "Okay" })).toBeChecked();
});

for (const scheme of ["light", "dark"] as const) {
  test(`habits, journal and tasks pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/");
    await check("home with six modules");

    await page.goto("/habits");
    await check("habits empty");
    await addHabit(page, "Read");
    await page.getByRole("button", { name: "Done today: Read" }).click();
    await check("habits with a streak");
    await page.getByRole("button", { name: "Add habit" }).click();
    await check("new habit sheet");
    await page.keyboard.press("Escape");

    await page.goto("/journal");
    await check("journal empty");
    const today = page.getByRole("region", { name: "Today" });
    await today.getByRole("radio", { name: "Good" }).check({ force: true });
    await today.getByLabel(/Notes/).fill("A fine day.");
    await today.getByRole("button", { name: "Save entry" }).click();
    await check("journal with an entry and a chart");

    await page.goto("/tasks");
    await check("tasks empty");
    await addTask(page, "Buy milk");
    await addTask(page, "Call dentist");
    await page.getByRole("button", { name: 'Mark "Call dentist" as done' }).click();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await check("tasks with a done list");
    await page.getByRole("button", { name: /^Buy milk/ }).click();
    await check("task sheet");
  });
}

test("the new screens fit a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const fits = async (label: string) => {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${label} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
  };
  await page.goto("/habits");
  await addHabit(page, "A habit with a rather long name to test wrapping");
  await fits("habits");
  await page.goto("/journal");
  await fits("journal");
  await page.goto("/tasks");
  await addTask(page, "A task with a rather long title to check that it truncates properly");
  await fits("tasks");
  await page.goto("/");
  await fits("home");
});
