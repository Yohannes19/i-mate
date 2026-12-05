import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addExpense } from "./helpers";
import { FakeServer, TOKEN } from "./fakeServer";

/** Write rows straight into IndexedDB, for set-ups too slow to click through. */
async function seed(page: Page, store: string, rows: unknown[]) {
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

test.describe("home", () => {
  test("shows the modules and nothing else", async ({ page }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    await expect(main.getByRole("list", { name: "Modules" }).getByRole("link")).toHaveCount(9);
    await expect(main.getByRole("button")).toHaveCount(0);
    await expect(main.getByRole("link")).toHaveCount(10); // nine tiles + the Brain circle, and no other links
  });

  test("the tiles show only the module's name: no figures, even when there is data", async ({ page }) => {
    // Put data in several modules, then check that Home reveals none of it.
    await page.goto("/expenses");
    await addExpense(page, { amount: "20", category: "Food", note: "lunch" });
    await page.goto("/body");
    await page.getByLabel(/Today.s weight/).fill("78.1");
    await page.getByRole("button", { name: "Save weight" }).click();
    await page.goto("/tasks");
    await page.getByLabel("New task").fill("Secret errand");
    await page.getByRole("button", { name: "Add task" }).click();

    await page.goto("/");
    const names = ["Expenses", "Fitness", "Reminders", "Habits", "Journal", "Tasks", "Notes", "Focus", "Body"];
    const tiles = page.getByRole("list", { name: "Modules" }).getByRole("link");
    await expect(tiles).toHaveText(names); // exactly the names, in order, and nothing more
    const text = (await page.getByRole("main").innerText()).toLowerCase();
    for (const leaked of ["20.00", "78.1", "secret errand", "lunch", "streak", "overdue", "open", "today"]) {
      expect(text, `Home leaked "${leaked}"`).not.toContain(leaked);
    }
  });

  test("each tile opens its module", async ({ page }) => {
    for (const name of ["Brain", "Notes", "Focus", "Body"]) {
      await page.goto("/");
      await page.getByRole("main").getByRole("link", { name: new RegExp(`^${name}$`) }).click();
      await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    }
  });
});

test.describe("home layout", () => {
  // A grid at EVERY size: never one tile per row (that would be a list).
  for (const [label, width, minColumns] of [["a 320 px phone", 320, 2], ["a 390 px phone", 390, 2], ["a tablet", 768, 3], ["a desktop", 1280, 3]] as const) {
    test(`is a grid of at least ${minColumns} columns on ${label}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      const boxes = await page.getByRole("list", { name: "Modules" }).getByRole("link").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      const firstRowTop = boxes[0].top;
      const columns = boxes.filter((b) => Math.abs(b.top - firstRowTop) < 2).length;
      expect(columns).toBeGreaterThanOrEqual(minColumns);
      for (const b of boxes) {
        expect(b.right, "a tile runs off the screen").toBeLessThanOrEqual(width);
        expect(b.left).toBeGreaterThanOrEqual(0);
      }
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    });
  }

  test("the Brain is a circle above the grid", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const brain = page.getByRole("main").getByRole("link", { name: "Brain" });
    const circle = await brain.locator("span").first().boundingBox();
    expect(circle!.width).toBeGreaterThan(150);
    expect(Math.abs(circle!.width - circle!.height)).toBeLessThan(1); // as wide as it is tall
    const radius = await brain.locator("span").first().evaluate((e) => getComputedStyle(e).borderTopLeftRadius);
    expect(parseFloat(radius)).toBeGreaterThanOrEqual(circle!.width / 2); // fully round
    const firstTile = await page.getByRole("list", { name: "Modules" }).getByRole("link").first().boundingBox();
    expect(firstTile!.y).toBeGreaterThan(circle!.y + circle!.height); // the grid is below it
  });
});

test.describe("notes", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/notes");
    await expect(page.getByRole("heading", { name: "Notes", level: 1 })).toBeVisible();
  });

  async function addNote(page: Page, title: string, body: string, pin = false) {
    await page.getByRole("button", { name: "Add note" }).click();
    const sheet = page.getByRole("dialog", { name: "New note" });
    await sheet.getByLabel(/Title/).fill(title);
    await sheet.getByLabel("Note", { exact: true }).fill(body);
    if (pin) await sheet.getByLabel("Pin to the top").check();
    await sheet.getByRole("button", { name: "Save note" }).click();
    await expect(sheet).toHaveCount(0);
  }

  test("an empty note is refused; a note with only text is fine", async ({ page }) => {
    await expect(page.getByText("No notes yet")).toBeVisible();
    await page.getByRole("button", { name: "Add note" }).click();
    const sheet = page.getByRole("dialog", { name: "New note" });
    await sheet.getByRole("button", { name: "Save note" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Write a title or some text.");
    await sheet.getByLabel("Note", { exact: true }).fill("only text here");
    await sheet.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByRole("button", { name: /only text here/ })).toBeVisible();
  });

  test("pinned notes come first, and search narrows the list", async ({ page }) => {
    await addNote(page, "Groceries", "oat milk and eggs");
    await addNote(page, "Ideas", "build a rocket");
    await addNote(page, "Passwords hint", "ask mum", true);
    const items = page.getByRole("list", { name: "Notes" }).getByRole("listitem");
    await expect(items.first()).toContainText("Pinned · Passwords hint");

    await page.getByLabel("Search notes").fill("milk");
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText("Groceries");
    await page.getByLabel("Search notes").fill("zzz");
    await expect(page.getByText("No notes match “zzz”.")).toBeVisible();
  });

  test("editing, deleting and Undo", async ({ page }) => {
    await addNote(page, "Draft", "first version");
    await page.getByRole("button", { name: /Draft/ }).click();
    const sheet = page.getByRole("dialog", { name: "Edit note" });
    await sheet.getByLabel("Note", { exact: true }).fill("second version");
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("button", { name: /Draft/ })).toContainText("second version");

    await page.getByRole("button", { name: /Draft/ }).click();
    await page.getByRole("dialog", { name: "Edit note" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText('Deleted "Draft"')).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: /Draft/ })).toBeVisible();
  });
});

test.describe("focus", () => {
  test("a session counts down, can be stopped early, and keeps the minutes done", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-05T10:00:00") });
    await page.goto("/focus");
    await page.getByLabel(/Working on/).fill("Write report");
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.getByRole("timer", { name: "Time left" })).toHaveText("25:00");
    await expect(page.getByText(/We.ll nudge you then/)).toBeVisible();

    await page.clock.fastForward("10:00");
    await expect(page.getByRole("timer", { name: "Time left" })).toHaveText(/^1[45]:\d\d$/);
    await page.getByRole("button", { name: "Stop session" }).click();
    await expect(page.getByText("Stopped. 10 min saved.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Totals" })).toContainText("10 min");
    await expect(page.getByRole("region", { name: "Recent sessions" })).toContainText("Write report");
  });

  test("running to the end records the full session and tidies the reminder away", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-05T10:00:00") });
    await page.goto("/focus");
    await page.getByRole("radio", { name: "15 min" }).check({ force: true });
    await page.getByRole("button", { name: "Start focus" }).click();

    await page.goto("/reminders"); // the end-of-session reminder exists meanwhile
    await expect(page.getByRole("button", { name: /^Focus session finished/ })).toBeVisible();

    await page.goto("/focus");
    await page.clock.fastForward("16:00");
    await expect(page.getByText("Focus session complete: 15 min")).toBeVisible();
    await expect(page.getByRole("region", { name: "Totals" })).toContainText("15 min");
    await expect(page.getByRole("button", { name: "Start focus" })).toBeVisible();

    await page.goto("/reminders");
    await expect(page.getByText("Nothing to remember")).toBeVisible();
  });

  test("a custom length is validated", async ({ page }) => {
    await page.goto("/focus");
    await page.getByLabel(/custom length/i).fill("300");
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.getByRole("alert")).toHaveText("Choose between 1 and 240 minutes.");
  });

  test("a session can be picked from open tasks, and survives a reload", async ({ page }) => {
    await page.goto("/tasks");
    await page.getByLabel("New task").fill("Draft the proposal");
    await page.getByRole("button", { name: "Add task" }).click();
    await page.goto("/focus");
    await page.getByLabel(/Pick from your tasks/).selectOption({ label: "Draft the proposal" });
    await expect(page.getByLabel(/Working on/)).toHaveValue("Draft the proposal");
    await page.getByRole("button", { name: "Start focus" }).click();
    await page.reload();
    await expect(page.getByRole("timer", { name: "Time left" })).toBeVisible(); // the timer didn't reset
  });
});

test.describe("body", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/body");
    await expect(page.getByRole("heading", { name: "Body", level: 1 })).toBeVisible();
  });

  test("log a weight (comma or dot), replace it, and see it on the tile", async ({ page }) => {
    await expect(page.getByText("No weight logged yet")).toBeVisible();
    await page.getByLabel(/Today.s weight/).fill("78,4");
    await page.getByRole("button", { name: "Save weight" }).click();
    await expect(page.getByRole("region", { name: "Latest" })).toContainText("78.4");
    await page.getByLabel(/Today.s weight/).fill("78.1");
    await page.getByRole("button", { name: "Save weight" }).click();
    await expect(page.getByRole("region", { name: "Latest" })).toContainText("78.1");
    await expect(page.getByRole("region", { name: "History" }).getByRole("listitem")).toHaveCount(1); // replaced, not added
  });

  test("nonsense and out-of-range weights are refused plainly", async ({ page }) => {
    await page.getByLabel(/Today.s weight/).fill("abc");
    await page.getByRole("button", { name: "Save weight" }).click();
    await expect(page.getByRole("alert")).toHaveText("Enter your weight like 78.4");
    await page.getByLabel(/Today.s weight/).fill("5");
    await page.getByRole("button", { name: "Save weight" }).click();
    await expect(page.getByRole("alert")).toHaveText("Enter a weight between 20 and 400 kg.");
  });

  test("a trend chart appears once there are two weights", async ({ page }) => {
    const iso = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    await seed(page, "weights", [
      { date: iso(-10), grams: 80000, updatedAt: 1 },
      { date: iso(-1), grams: 79400, updatedAt: 1 },
    ]);
    await page.reload();
    await expect(page.getByRole("region", { name: "Latest" })).toContainText("−0.6 kg in the last 30 days");
    await expect(page.getByRole("img", { name: /Weight over the last 30 days: 80 kg to 79.4 kg/ })).toBeVisible();
  });

  test("deleting a weight can be undone", async ({ page }) => {
    await page.getByLabel(/Today.s weight/).fill("80");
    await page.getByRole("button", { name: "Save weight" }).click();
    await page.getByRole("button", { name: "Delete weight for Today" }).click();
    await expect(page.getByText("No weight logged yet")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("region", { name: "Latest" })).toContainText("80");
  });
});

test.describe("the brain", () => {
  let server: FakeServer;
  test.beforeEach(async ({ context }) => {
    server = new FakeServer();
    await server.install(context);
  });

  test("answers on the phone, says so, and shows exactly what it can see", async ({ page }) => {
    await page.goto("/expenses");
    await addExpense(page, { amount: "12,50", category: "Food", note: "lunch" });
    await page.goto("/brain");
    await expect(page.getByText("On this phone, no AI model")).toBeVisible();

    await page.getByRole("button", { name: "How much have I spent this month?" }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText("Spent €12.50 this month across 1 expenses.");
    await expect(log).toContainText("On this phone");

    await page.getByText("What the Brain can see").click();
    const seen = page.getByText(/^Today is \d{4}-\d{2}-\d{2}\./);
    await expect(seen).toContainText("## Expenses");
    await expect(seen).toContainText("Spent €12.50");
    await expect(seen).not.toContainText("lunch"); // free text never goes in
  });

  test("an overview covers every module; an unknown question says what it can do", async ({ page }) => {
    await page.goto("/brain");
    await page.getByLabel("Ask a question").fill("Give me an overview of today");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    for (const name of ["Expenses", "Fitness", "Habits", "Tasks", "Focus", "Body"]) await expect(log).toContainText(name);

    await page.getByLabel("Ask a question").fill("what is the capital of France");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(log).toContainText("I can answer questions about");
  });

  test("it finds a pattern that crosses modules (mood vs workouts)", async ({ page }) => {
    await page.goto("/");
    const iso = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    await seed(page, "journal", [
      ...[1, 2, 3, 4].map((n) => ({ date: iso(-n), mood: 5, text: "", updatedAt: 1 })),
      ...[6, 7, 8, 9].map((n) => ({ date: iso(-n), mood: 2, text: "", updatedAt: 1 })),
    ]);
    await seed(page, "workouts", [1, 2, 3, 4].map((n) => ({ id: `w${n}`, date: iso(-n), name: "Push", createdAt: 1 })));
    await page.goto("/brain");
    const patterns = page.getByRole("region", { name: "Patterns" });
    await expect(patterns).toContainText("higher on days you work out");
    await expect(patterns).toContainText("not proof of cause");
  });

  test("with cloud on and the device paired, the question goes to Claude with the shown summary", async ({ page }) => {
    await page.goto("/");
    await seed(page, "settings", [{ key: "apiToken", value: TOKEN }]);
    await page.goto("/brain");
    await page.getByLabel("Ask Claude in the cloud for smarter answers").check();
    await expect(page.getByText("Claude (cloud)", { exact: true }).first()).toBeVisible();
    await page.getByLabel("Ask a question").fill("How is my week going?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText("Claude says: How is my week going?");
    expect(server.askedWith).toHaveLength(1);
    expect(server.askedWith[0].context).toMatch(/^Today is \d{4}-\d{2}-\d{2}\./);
    expect(server.askedWith[0].context).toContain("## Expenses");
  });

  test("when Claude is unavailable it falls back to the phone and says so", async ({ page }) => {
    await page.goto("/");
    await seed(page, "settings", [{ key: "apiToken", value: TOKEN }]);
    server.ai = "busy";
    await page.goto("/brain");
    await page.getByLabel("Ask Claude in the cloud for smarter answers").check();
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText("Claude couldn't answer: The AI is busy. Try again in a minute. Answered on this phone instead.");
    await expect(log).toContainText("Expenses"); // and it still answered
  });

  test("cloud on but not paired explains how to pair, and still answers locally", async ({ page }) => {
    await page.goto("/brain");
    await page.getByLabel("Ask Claude in the cloud for smarter answers").check();
    await expect(page.getByText(/isn.t paired with your server yet/)).toBeVisible();
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("isn't paired");
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Expenses");
    expect(server.askedWith).toHaveLength(0); // nothing was sent
  });

  test("cloud mode is off by default and nothing is sent until it is switched on", async ({ page }) => {
    await page.goto("/brain");
    await expect(page.getByLabel("Ask Claude in the cloud for smarter answers")).not.toBeChecked();
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Expenses");
    expect(server.calls.filter((c) => c.path === "/v1/ai/ask")).toHaveLength(0);
  });
});

for (const scheme of ["light", "dark"] as const) {
  test(`the new screens pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/");
    await check("home with ten modules");

    await page.goto("/brain");
    await check("brain empty");
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Expenses");
    await page.getByText("What the Brain can see").click();
    await check("brain with a conversation");

    await page.goto("/notes");
    await check("notes empty");
    await page.getByRole("button", { name: "Add note" }).click();
    await page.getByRole("dialog").getByLabel("Note", { exact: true }).fill("hello");
    await page.getByRole("dialog").getByRole("button", { name: "Save note" }).click();
    await check("notes with a note");
    await page.getByRole("button", { name: /hello/ }).click();
    await check("note sheet");
    await page.keyboard.press("Escape");

    await page.goto("/focus");
    await check("focus idle");
    await page.getByRole("button", { name: "Start focus" }).click();
    await check("focus running");

    await page.goto("/body");
    await check("body empty");
    await page.getByLabel(/Today.s weight/).fill("80");
    await page.getByRole("button", { name: "Save weight" }).click();
    await check("body with a weight");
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
  for (const path of ["/", "/brain", "/notes", "/focus", "/body"]) {
    await page.goto(path);
    await fits(path);
  }
  await page.goto("/brain");
  await page.getByRole("button", { name: "Give me an overview of today" }).click();
  await page.getByText("What the Brain can see").click();
  await fits("brain with a conversation");
});
