import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { EMAIL, FakeServer, TOKEN } from "./fakeServer";
import { seed } from "./helpers";

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const expense = (id: string, note: string, amountCents = 1250) => ({ id, amountCents, category: "food", note, date: todayLocal(), createdAt: Date.now() });

/** A separate browser profile: its own IndexedDB, like another phone. */
async function phone(browser: Browser, server: FakeServer): Promise<Page> {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 } });
  await server.install(context);
  const page = await context.newPage();
  await page.goto("/");
  await seed(page, "settings", [
    { key: "apiToken", value: TOKEN },
    { key: "deviceId", value: "dev-e2e" },
    { key: "accountEmail", value: EMAIL },
  ]);
  return page;
}

const panel = (page: Page) => page.getByRole("region", { name: "Sync" });
async function openSettings(page: Page) {
  await page.goto("/settings");
  await expect(panel(page)).toBeVisible();
}
async function turnOn(page: Page) {
  await openSettings(page);
  await panel(page).getByRole("button", { name: "Turn on sync" }).click();
}
async function seeExpense(page: Page, note: string) {
  await page.goto("/expenses");
  await expect(page.getByText(note, { exact: true })).toBeVisible();
}

test("signed out, sync asks you to sign in first", async ({ page }) => {
  await page.goto("/settings");
  await expect(panel(page)).toContainText("Sign in to keep your data under your account");
  await expect(panel(page).getByRole("button", { name: "Turn on sync" })).toHaveCount(0);
});

test("turning it on with an empty cloud sends what is on the phone, and says what that means", async ({ browser }) => {
  const server = new FakeServer();
  const page = await phone(browser, server);
  await seed(page, "expenses", [expense("e1", "SYNC-LUNCH")]);
  await openSettings(page);
  await expect(panel(page)).toContainText("not encrypted there"); // honest about what it is
  await panel(page).getByRole("button", { name: "Turn on sync" }).click();
  await expect(panel(page)).toContainText("Up to date");
  expect(server.records.get("expenses|e1")).toMatchObject({ deleted: false, data: { note: "SYNC-LUNCH" } });
  expect(JSON.stringify([...server.records.values()])).not.toContain(TOKEN); // never the login
});

test("a second phone gets the first phone's data, and changes follow both ways", async ({ browser }) => {
  const server = new FakeServer();
  const a = await phone(browser, server);
  await seed(a, "expenses", [expense("e1", "FROM-PHONE-A")]);
  await turnOn(a);
  await expect(panel(a)).toContainText("Up to date");

  const b = await phone(browser, server);
  await seed(b, "expenses", [expense("local-b", "ONLY-ON-B")]);
  await turnOn(b);
  const choice = panel(b).getByRole("group", { name: "Your account already has data in the cloud" });
  await expect(choice).toBeVisible();
  await choice.getByRole("button", { name: "Use the cloud’s data" }).click();
  await expect(panel(b)).toContainText("Up to date");
  await seeExpense(b, "FROM-PHONE-A");
  await expect(b.getByText("ONLY-ON-B", { exact: true })).toHaveCount(0); // replaced...

  // ...but not lost: a copy was kept
  await openSettings(b);
  await expect(panel(b).getByRole("group", { name: "Data from before sync" })).toBeVisible();

  // A new expense on B reaches A.
  await b.goto("/expenses");
  await b.getByRole("button", { name: "Add expense" }).click();
  const sheet = b.getByRole("dialog", { name: "Add expense" });
  await sheet.getByLabel("Amount (€)").fill("9");
  await sheet.getByRole("radio", { name: "Fun" }).check({ force: true });
  await sheet.getByLabel(/Note/).fill("ADDED-ON-B");
  await sheet.getByRole("button", { name: "Save expense" }).click();
  await expect.poll(() => [...server.records.values()].some((r) => (r.data as { note?: string } | null)?.note === "ADDED-ON-B")).toBe(true);
  await openSettings(a);
  await panel(a).getByRole("button", { name: "Sync now" }).click();
  await seeExpense(a, "ADDED-ON-B");

  // A deletion on A reaches B.
  await a.goto("/expenses");
  await a.getByText("FROM-PHONE-A", { exact: true }).click();
  await a.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => server.records.get("expenses|e1")?.deleted).toBe(true);
  await openSettings(b);
  await panel(b).getByRole("button", { name: "Sync now" }).click();
  await b.goto("/expenses");
  await expect(b.getByText("ADDED-ON-B", { exact: true })).toBeVisible();
  await expect(b.getByText("FROM-PHONE-A", { exact: true })).toHaveCount(0);
});

test("cleared browser data is not the end: sign in again and the data comes back", async ({ browser }) => {
  const server = new FakeServer();
  const page = await phone(browser, server);
  await seed(page, "expenses", [expense("e1", "SURVIVES-A-WIPE")]);
  await turnOn(page);
  await expect(panel(page)).toContainText("Up to date");

  // The person clears "cookies and site data".
  await page.evaluate(async () => {
    for (const db of await indexedDB.databases()) if (db.name) indexedDB.deleteDatabase(db.name);
  });
  await page.goto("/");
  await seed(page, "settings", [
    { key: "apiToken", value: TOKEN },
    { key: "deviceId", value: "dev-e2e" },
    { key: "accountEmail", value: EMAIL },
  ]);
  await turnOn(page);
  await panel(page).getByRole("group", { name: "Your account already has data in the cloud" }).getByRole("button", { name: "Use the cloud’s data" }).click();
  await expect(panel(page)).toContainText("Up to date");
  await seeExpense(page, "SURVIVES-A-WIPE");
});

test("'Combine both' keeps both phones' records", async ({ browser }) => {
  const server = new FakeServer();
  const a = await phone(browser, server);
  await seed(a, "expenses", [expense("a1", "A-RECORD")]);
  await turnOn(a);
  await expect(panel(a)).toContainText("Up to date");
  const b = await phone(browser, server);
  await seed(b, "expenses", [expense("b1", "B-RECORD")]);
  await turnOn(b);
  await panel(b).getByRole("button", { name: "Combine both" }).click();
  await expect(panel(b)).toContainText("Up to date");
  await seeExpense(b, "A-RECORD");
  await expect(b.getByText("B-RECORD", { exact: true })).toBeVisible();
  await expect.poll(() => server.records.has("expenses|b1")).toBe(true);
});

test("the earlier data can be put back after choosing the cloud's", async ({ browser }) => {
  const server = new FakeServer();
  const a = await phone(browser, server);
  await seed(a, "expenses", [expense("a1", "CLOUD-RECORD")]);
  await turnOn(a);
  await expect(panel(a)).toContainText("Up to date");
  const b = await phone(browser, server);
  await seed(b, "expenses", [expense("b1", "EARLIER-B")]);
  await turnOn(b);
  await panel(b).getByRole("button", { name: "Use the cloud’s data" }).click();
  await expect(panel(b)).toContainText("Up to date");
  await panel(b).getByRole("button", { name: "Put it back" }).click();
  await expect(panel(b).getByRole("group", { name: "Data from before sync" })).toHaveCount(0);
  await seeExpense(b, "EARLIER-B");
});

test("offline edits wait and arrive when the server is back", async ({ browser }) => {
  const server = new FakeServer();
  const page = await phone(browser, server);
  await turnOn(page);
  await expect(panel(page)).toContainText("Up to date");
  server.down = true;
  await seed(page, "expenses", [expense("e1", "MADE-OFFLINE")]);
  await panel(page).getByRole("button", { name: "Sync now" }).click();
  await expect(panel(page)).toContainText("Can't reach the server");
  await seeExpense(page, "MADE-OFFLINE"); // the app itself never needed the network
  server.down = false;
  await openSettings(page);
  await panel(page).getByRole("button", { name: "Sync now" }).click();
  await expect(panel(page)).toContainText("Up to date");
  expect(server.records.get("expenses|e1")).toMatchObject({ deleted: false });
});

test("deleting the cloud data empties the server, turns sync off, and leaves the phone alone", async ({ browser }) => {
  const server = new FakeServer();
  const page = await phone(browser, server);
  await seed(page, "expenses", [expense("e1", "STAYS-ON-PHONE")]);
  await turnOn(page);
  await expect(panel(page)).toContainText("Up to date");
  await panel(page).getByRole("button", { name: "Delete my cloud data" }).click();
  await panel(page).getByRole("button", { name: "Delete cloud data" }).click();
  await expect(panel(page).getByRole("button", { name: "Turn on sync" })).toBeVisible();
  expect(server.records.size).toBe(0);
  await seeExpense(page, "STAYS-ON-PHONE");
});

test("turning sync off stops sending", async ({ browser }) => {
  const server = new FakeServer();
  const page = await phone(browser, server);
  await turnOn(page);
  await expect(panel(page)).toContainText("Up to date");
  await panel(page).getByRole("button", { name: "Turn off sync" }).click();
  await expect(panel(page).getByRole("button", { name: "Turn on sync" })).toBeVisible();
  await seed(page, "expenses", [expense("e9", "NOT-SENT")]);
  await page.waitForTimeout(1500);
  expect(server.records.has("expenses|e9")).toBe(false);
});

for (const scheme of ["light", "dark"] as const) {
  test(`sync settings pass axe, ${scheme} mode`, async ({ browser }) => {
    const server = new FakeServer();
    const a = await phone(browser, server);
    await seed(a, "expenses", [expense("a1", "A")]);
    const check = async (page: Page, screen: string) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await openSettings(a);
    await check(a, "off");
    await panel(a).getByRole("button", { name: "Turn on sync" }).click();
    await expect(panel(a)).toContainText("Up to date");
    await check(a, "on");
    const b = await phone(browser, server);
    await turnOn(b);
    await expect(panel(b).getByRole("group", { name: "Your account already has data in the cloud" })).toBeVisible();
    await check(b, "choice");
  });
}

test("sync settings fit a 320px phone", async ({ browser }) => {
  const server = new FakeServer();
  const a = await phone(browser, server);
  await a.setViewportSize({ width: 320, height: 640 });
  await seed(a, "expenses", [expense("a1", "A")]);
  await turnOn(a);
  await expect(panel(a)).toContainText("Up to date");
  const widths = await a.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(widths.s).toBeLessThanOrEqual(widths.c);
});
