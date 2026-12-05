import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { FakeServer, GOOD_CODE, TOKEN, stubPush } from "./fakeServer";
import { logSet, startWorkout } from "./helpers";

let server: FakeServer;
test.beforeEach(async ({ page, context }) => {
  server = new FakeServer();
  await server.install(context);
  await stubPush(page);
});

async function addReminder(page: Page, title: string, quick = "In 1 hour") {
  await page.getByRole("button", { name: "Add reminder" }).click();
  const sheet = page.getByRole("dialog", { name: "New reminder" });
  await sheet.getByLabel("Remind me to").fill(title);
  await sheet.getByRole("button", { name: quick }).click();
  await sheet.getByRole("button", { name: "Set reminder" }).click();
  await expect(sheet).toHaveCount(0);
}

async function turnOn(page: Page, code = GOOD_CODE) {
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  const pair = page.getByRole("dialog", { name: "Pair this device" });
  await pair.getByLabel("Pairing code").fill(code);
  await pair.getByRole("button", { name: "Pair and turn on" }).click();
}

test.describe("reminders", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/reminders");
    await expect(page.getByRole("heading", { name: "Reminders", level: 1 })).toBeVisible();
  });

  test("an empty list invites you to add one", async ({ page }) => {
    await expect(page.getByText("Nothing to remember")).toBeVisible();
  });

  test("adding a reminder shows it with its time", async ({ page }) => {
    await addReminder(page, "Call mum");
    await expect(page.getByRole("button", { name: /^Call mum/ })).toBeVisible();
    await expect(page.getByText(/Reminder set for/)).toBeVisible();
    await expect(page.getByText("Nothing to remember")).toHaveCount(0);
  });

  test("a reminder needs a title and a time in the future", async ({ page }) => {
    await page.getByRole("button", { name: "Add reminder" }).click();
    const sheet = page.getByRole("dialog", { name: "New reminder" });
    await sheet.getByRole("button", { name: "Set reminder" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Give the reminder a title.");

    await sheet.getByLabel("Remind me to").fill("Too late");
    await sheet.getByLabel("When").fill("2020-01-01T09:00");
    await sheet.getByRole("button", { name: "Set reminder" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Choose a time in the future.");
  });

  test("editing and deleting work, and delete can be undone", async ({ page }) => {
    await addReminder(page, "Pay rent");
    await page.getByRole("button", { name: /^Pay rent/ }).click();
    const sheet = page.getByRole("dialog", { name: "Edit reminder" });
    await sheet.getByLabel("Remind me to").fill("Pay the rent");
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("button", { name: /^Pay the rent/ })).toBeVisible();

    await page.getByRole("button", { name: /^Pay the rent/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("Nothing to remember")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: /^Pay the rent/ })).toBeVisible();
  });

  test("marking done moves it to Done, and Undo brings it back", async ({ page }) => {
    await addReminder(page, "Take vitamins");
    await page.getByRole("button", { name: 'Mark "Take vitamins" as done' }).click();
    await expect(page.getByText("Done: Take vitamins")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Take vitamins/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: /^Take vitamins/ })).toBeVisible();
  });

  test("a repeating reminder is skipped, never 'done'", async ({ page }) => {
    await page.getByRole("button", { name: "Add reminder" }).click();
    const sheet = page.getByRole("dialog", { name: "New reminder" });
    await sheet.getByLabel("Remind me to").fill("Water plants");
    await sheet.getByRole("button", { name: "Tomorrow morning" }).click();
    await sheet.getByLabel("Repeat").selectOption("weekly");
    await sheet.getByRole("button", { name: "Set reminder" }).click();
    await expect(page.getByRole("button", { name: /^Water plants/ })).toContainText("Every week");
    await page.getByRole("button", { name: 'Skip the next "Water plants"' }).click();
    await expect(page.getByText(/^Skipped/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Water plants/ })).toBeVisible(); // still there
  });
});

test("when a reminder's time passes it moves to Earlier, where it can be snoozed", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-03T10:00:00") });
  await page.goto("/reminders");
  await addReminder(page, "Stand up");
  await page.clock.fastForward("02:00:00"); // two hours pass with the app open
  const earlier = page.getByRole("region", { name: "Earlier" });
  await expect(earlier).toContainText("Stand up");
  await earlier.getByRole("button", { name: "Snooze 10 min" }).click();
  await expect(page.getByRole("region", { name: "Earlier" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Stand up/ })).toBeVisible();
});

test.describe("notifications and the server", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/reminders");
  });

  test("a wrong pairing code is refused, plainly", async ({ page }) => {
    await turnOn(page, "wrong");
    await expect(page.getByRole("dialog", { name: "Pair this device" }).getByRole("alert")).toHaveText("That pairing code isn't right.");
    expect(server.endpoint).toBeNull();
  });

  test("pairing turns notifications on, and existing reminders are sent to the server", async ({ page }) => {
    await addReminder(page, "Before pairing"); // made while not paired: stays on the phone
    expect(server.reminders.size).toBe(0);

    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    expect(server.endpoint).toBe("https://push.example.test/e2e-endpoint");
    await expect.poll(() => server.reminders.size).toBe(1);
    expect([...server.reminders.values()][0]).toMatchObject({ title: "Before pairing", repeat: "none" });
  });

  test("once paired, adding, editing and deleting reach the server (with only title and time)", async ({ page }) => {
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();

    await addReminder(page, "Dentist");
    await expect.poll(() => server.reminders.size).toBe(1);
    const sent = [...server.reminders.values()][0];
    expect(Object.keys(sent).sort()).toEqual(["anchorDay", "dueAt", "repeat", "timezone", "title"]); // nothing else leaves the phone
    expect(sent.title).toBe("Dentist");

    await page.getByRole("button", { name: /^Dentist/ }).click();
    await page.getByRole("dialog").getByLabel("Remind me to").fill("Dentist at 3");
    await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => [...server.reminders.values()][0]?.title).toBe("Dentist at 3");

    await page.getByRole("button", { name: 'Mark "Dentist at 3" as done' }).click(); // done cancels it on the server
    await expect.poll(() => server.reminders.size).toBe(0);
  });

  test("changes made with no signal are kept and sent when the phone is back online", async ({ page, context }) => {
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();

    server.down = true; // no signal
    await addReminder(page, "Written offline");
    await page.waitForTimeout(800);
    expect(server.reminders.size).toBe(0);
    await expect(page.getByRole("button", { name: /^Written offline/ })).toBeVisible(); // saved on the phone

    server.down = false;
    await context.setOffline(true);
    await context.setOffline(false); // fires the browser's "online" event
    await expect.poll(() => server.reminders.size, { timeout: 8000 }).toBe(1);
    expect([...server.reminders.values()][0].title).toBe("Written offline");
  });

  test("'Send me a test' asks the server to push", async ({ page }) => {
    await turnOn(page);
    await page.getByRole("button", { name: "Send me a test" }).click();
    await expect(page.getByText(/Sent\. It should reach this phone/)).toBeVisible();
    expect(server.callsTo("POST", "/v1/test-push")).toHaveLength(1);
  });

  test("turning notifications off unsubscribes", async ({ page }) => {
    await turnOn(page);
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByText("Notifications are off for this device.")).toBeVisible();
    await expect.poll(() => server.endpoint).toBeNull();
  });

  test("the pairing token is never in a backup file", async ({ page }, info) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }));
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    await addReminder(page, "Backed up");
    await page.goto("/settings");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
    const file = info.outputPath("backup.json");
    await download.saveAs(file);
    const text = await readFile(file, "utf8");
    expect(text).not.toContain(TOKEN);
    expect(JSON.parse(text).reminders).toHaveLength(1); // but the reminder itself is
  });
});

test.describe("when notifications can't work, it says why", () => {
  test("an iPhone in a Safari tab is told to install the app first", async ({ browser }) => {
    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto("/reminders");
    await expect(page.getByText("On iPhone, reminders can only reach you through the installed app.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Turn on notifications" })).toHaveCount(0);
    await context.close();
  });

  test("blocked permission explains how to allow it", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await stubPush(page, "denied");
    await page.goto("/reminders");
    await expect(page.getByText(/Notifications are blocked for personalOS/)).toBeVisible();
    await context.close();
  });
});

test.describe("a real push reaches the real service worker", () => {
  test("it fetches the waiting text and shows a notification (no text travels in the push)", async ({ page, context }) => {
    await context.grantPermissions(["notifications"]); // the real permission, for the real service worker
    await page.goto("/reminders");
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);

    server.inbox.push({ id: "n1", title: "Call mum", createdAt: Date.now() });
    const cdp = await context.newCDPSession(page);
    const registration = new Promise<string>((resolve) =>
      cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => resolve(e.registrations[0].registrationId)),
    );
    await cdp.send("ServiceWorker.enable");
    const registrationId = await registration;
    // Deliver an EMPTY push, exactly what the server sends.
    await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(page.url()).origin, registrationId, data: "" });

    await expect
      .poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title)))
      .toEqual(["Call mum"]);
    expect(server.callsTo("POST", "/v1/inbox/claim")).toHaveLength(1);
  });

  test("with no signal it still shows something (browsers require it)", async ({ page, context }) => {
    await context.grantPermissions(["notifications"]); // the real permission, for the real service worker
    await page.goto("/reminders");
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);

    server.down = true;
    const cdp = await context.newCDPSession(page);
    const registration = new Promise<string>((resolve) =>
      cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => resolve(e.registrations[0].registrationId)),
    );
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(page.url()).origin, registrationId: await registration, data: "" });
    await expect
      .poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title)))
      .toEqual(["You have a reminder"]);
  });
});

test("a workout can create a linked reminder, which links back", async ({ page }) => {
  await startWorkout(page, "Push");
  await logSet(page, "Bench press", "60", "8");
  await page.getByRole("button", { name: "Remind me to train again" }).click();
  const sheet = page.getByRole("dialog", { name: "New reminder" });
  await expect(sheet.getByLabel("Remind me to")).toHaveValue("Train again");
  await expect(sheet).toContainText("Linked to: Push");
  await sheet.getByRole("button", { name: "Set reminder" }).click();

  await page.goto("/reminders");
  const link = page.getByRole("link", { name: /About: Push/ });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/fitness\/workout\//);
  await expect(page.getByRole("heading", { name: "Push", level: 1 })).toBeVisible();
});

test("the Home screen is a launcher: a tile per module, each opening that module", async ({ page }) => {
  await page.goto("/");
  const tiles = page.getByRole("list", { name: "Modules" });
  await expect(tiles.getByRole("link")).toHaveCount(6);
  for (const name of ["Expenses", "Fitness", "Reminders", "Habits", "Journal", "Tasks"]) await expect(tiles.getByRole("link", { name })).toBeVisible();
  await tiles.getByRole("link", { name: /Reminders/ }).click();
  await expect(page).toHaveURL(/\/reminders$/);

  await page.goto("/");
  const quick = page.getByRole("list", { name: "Quick add" });
  await expect(quick.getByRole("link")).toHaveCount(6);
  await quick.getByRole("link", { name: "Reminder" }).click();
  await expect(page.getByRole("dialog", { name: "New reminder" })).toBeVisible();
});

test("the Reminders tile shows what is coming, and what was missed", async ({ page }) => {
  await page.goto("/reminders");
  await addReminder(page, "Book flights", "Tomorrow morning");
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Modules" }).getByRole("link", { name: /Reminders/ })).toContainText("Next: Book flights");
});

for (const scheme of ["light", "dark"] as const) {
  test(`reminder screens and sheets pass axe, ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const check = async (screen: string) => {
      await page.waitForTimeout(450);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes[0]?.target.join(" ")}`), `${screen} (${scheme})`).toEqual([]);
    };
    await page.goto("/");
    await check("home launcher");
    await page.goto("/reminders");
    await check("reminders empty, with notification panel");
    await addReminder(page, "Call mum");
    await addReminder(page, "Pay rent", "Tomorrow morning");
    await check("reminders populated");
    await page.getByRole("button", { name: "Add reminder" }).click();
    await check("new reminder sheet");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Turn on notifications" }).click();
    await check("pairing sheet");
    await page.keyboard.press("Escape");
    await page.goto("/settings");
    await check("settings with notifications");
  });
}

test("reminder screens fit a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/reminders", "/settings"]) {
    await page.goto(path);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth, `${path} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
  }
  await page.goto("/reminders");
  await addReminder(page, "A fairly long reminder title to make sure it wraps nicely");
  await page.getByRole("button", { name: "Add reminder" }).click();
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
