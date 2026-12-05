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
    await expect(main.getByRole("list", { name: "Modules" }).getByRole("link")).toHaveCount(4);
    await expect(main.getByRole("button")).toHaveCount(0);
    await expect(main.getByRole("link")).toHaveCount(5); // four tiles + the Brain circle, and no other links
  });

  test("the tiles show only the module's name: no figures, even when there is data", async ({ page }) => {
    // Put data in several modules, then check that Home reveals none of it.
    await page.goto("/expenses");
    await addExpense(page, { amount: "20", category: "Food", note: "lunch" });
    await page.goto("/journal");
    const entry = page.getByRole("region", { name: "Today" });
    await entry.getByRole("radio", { name: "Good" }).check({ force: true });
    await entry.getByLabel(/Notes/).fill("Secret thought");
    await entry.getByRole("button", { name: "Save entry" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.goto("/");
    const names = ["Expenses", "Fitness", "Reminders", "Journal"];
    const tiles = page.getByRole("list", { name: "Modules" }).getByRole("link");
    await expect(tiles).toHaveText(names); // exactly the names, in order, and nothing more
    const text = (await page.getByRole("main").innerText()).toLowerCase();
    for (const leaked of ["20.00", "secret thought", "lunch", "streak", "overdue", "today", "mood"]) {
      expect(text, `Home leaked "${leaked}"`).not.toContain(leaked);
    }
  });

  test("each tile opens its module", async ({ page }) => {
    for (const name of ["Brain", "Expenses", "Fitness", "Reminders", "Journal"]) {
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
    for (const name of ["Expenses", "Fitness", "Reminders", "Journal"]) await expect(log).toContainText(name);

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

  test("with cloud on and signed in, the question goes to Gemini with the shown summary", async ({ page }) => {
    await page.goto("/");
    await seed(page, "settings", [{ key: "apiToken", value: TOKEN }]);
    await page.goto("/brain");
    await page.getByLabel("Ask Gemini in the cloud for smarter answers").check();
    await expect(page.getByText("Gemini (cloud)", { exact: true }).first()).toBeVisible();
    await page.getByLabel("Ask a question").fill("How is my week going?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText("Gemini says: How is my week going?");
    expect(server.askedWith).toHaveLength(1);
    expect(server.askedWith[0].context).toMatch(/^Today is \d{4}-\d{2}-\d{2}\./);
    expect(server.askedWith[0].context).toContain("## Expenses");
  });

  test("when Gemini is unavailable it falls back to the phone and says so", async ({ page }) => {
    await page.goto("/");
    await seed(page, "settings", [{ key: "apiToken", value: TOKEN }]);
    server.ai = "busy";
    await page.goto("/brain");
    await page.getByLabel("Ask Gemini in the cloud for smarter answers").check();
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log).toContainText("Gemini couldn't answer: The AI is busy. Try again in a minute. Answered on this phone instead.");
    await expect(log).toContainText("Expenses"); // and it still answered
  });

  test("cloud on but signed out explains how to sign in, and still answers locally", async ({ page }) => {
    await page.goto("/brain");
    await page.getByLabel("Ask Gemini in the cloud for smarter answers").check();
    await expect(page.getByText(/You.re not signed in/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in from Settings" })).toBeVisible();
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("You're not signed in");
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Expenses");
    expect(server.askedWith).toHaveLength(0); // nothing was sent
  });

  test("cloud mode is off by default and nothing is sent until it is switched on", async ({ page }) => {
    await page.goto("/brain");
    await expect(page.getByLabel("Ask Gemini in the cloud for smarter answers")).not.toBeChecked();
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Expenses");
    expect(server.calls.filter((c) => c.path === "/v1/ai/ask")).toHaveLength(0);
  });
});

for (const scheme of ["light", "dark"] as const) {
  test(`home and the brain pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/");
    await check("home");
    await page.goto("/brain");
    await check("brain empty");
    await page.getByRole("button", { name: "Give me an overview of today" }).click();
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Expenses");
    await page.getByText("What the Brain can see").click();
    await check("brain with a conversation");
  });
}

test("home and the brain fit a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/brain"]) {
    await page.goto(path);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth, `${path} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
  }
});
