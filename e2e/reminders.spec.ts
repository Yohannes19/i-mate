import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { EMAIL, FakeServer, GOOD_CODE, PASSWORD, TOKEN, stubPush } from "./fakeServer";
import { logSet, startWorkout, overflowers } from "./helpers";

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

/** Fill in and submit the account sheet (opened from "Sign in to turn on notifications"). */
async function account(page: Page, { create = true, email = EMAIL, password = PASSWORD, invite = GOOD_CODE } = {}) {
  await page.getByRole("button", { name: "Sign in to turn on notifications" }).click();
  const sheet = page.getByRole("dialog", { name: "Sign in" });
  if (create) await sheet.getByRole("button", { name: "Create an account instead" }).click();
  const open = page.getByRole("dialog", { name: create ? "Create an account" : "Sign in" });
  await open.getByLabel("Email").fill(email);
  await open.getByLabel("Password").fill(password);
  if (create) await open.getByLabel("Invite code").fill(invite);
  await open.getByRole("button", { name: create ? "Create account" : "Sign in", exact: true }).click();
  return open;
}

/** The whole way in: create an account, then turn notifications on. */
async function turnOn(page: Page) {
  const sheet = await account(page);
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Turn on notifications" }).click();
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

  test("a wrong invite code is refused, plainly, and no account is made", async ({ page }) => {
    const sheet = await account(page, { invite: "wrong" });
    await expect(sheet.getByRole("alert")).toHaveText("That invite code isn't right.");
    expect(server.accounts.size).toBe(0);
    expect(server.endpoint).toBeNull();
  });

  test("a weak password or bad email is caught before the server is asked", async ({ page }) => {
    const sheet = await account(page, { password: "short" });
    await expect(sheet.getByRole("alert")).toHaveText("Use a password of at least 10 characters.");
    await sheet.getByLabel("Email").fill("not-an-email");
    await sheet.getByLabel("Password").fill(PASSWORD);
    await sheet.getByRole("button", { name: "Create account" }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Enter a valid email address.");
    expect(server.calls.filter((c) => c.path.startsWith("/api/auth"))).toHaveLength(0);
  });

  test("signing up twice with the same email says to sign in instead", async ({ page }) => {
    server.accounts.set(EMAIL, PASSWORD);
    const sheet = await account(page);
    await expect(sheet.getByRole("alert")).toHaveText("There is already an account with that email. Sign in instead.");
  });

  test("an existing account signs in, and a wrong password is refused without saying which part was wrong", async ({ page }) => {
    server.accounts.set(EMAIL, PASSWORD);
    const wrong = await account(page, { create: false, password: "not the password" });
    await expect(wrong.getByRole("alert")).toHaveText("That email or password isn't right.");
    await wrong.getByLabel("Password").fill(PASSWORD);
    await wrong.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(wrong).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
  });

  test("signing in turns notifications on, and existing reminders are sent to the server", async ({ page }) => {
    await addReminder(page, "Before signing in"); // made while signed out: stays on the phone
    expect(server.reminders.size).toBe(0);

    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    expect(server.endpoint).toBe("https://push.example.test/e2e-endpoint");
    await expect.poll(() => server.reminders.size).toBe(1);
    expect([...server.reminders.values()][0]).toMatchObject({ title: "Before signing in", repeat: "none" });
  });

  test("once signed in, adding, editing and deleting reach the server (with only title and time)", async ({ page }) => {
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

  test("the sign-in token and email are never in a backup file", async ({ page }, info) => {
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
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain("dev-e2e");
    expect(JSON.parse(text).reminders).toHaveLength(1); // but the reminder itself is
  });

  test("signing out stops notifications here, tells the server, and keeps every reminder on the phone", async ({ page }) => {
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    await addReminder(page, "Stays on the phone");
    await expect.poll(() => server.reminders.size).toBe(1);

    await page.goto("/settings");
    const panel = page.getByRole("region", { name: "Account" });
    await expect(panel).toContainText(`Signed in as ${EMAIL}`);
    await panel.getByRole("button", { name: "Sign out" }).click();
    await expect(panel.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();

    expect(server.devices.size).toBe(0); // the server forgot this phone...
    expect(server.reminders.size).toBe(0); // ...and its copies of the reminders
    expect(server.callsTo("POST", "/api/auth/sign-out")).toHaveLength(1);

    await page.goto("/reminders");
    await expect(page.getByRole("button", { name: /^Stays on the phone/ })).toBeVisible(); // still here
    await expect(page.getByRole("button", { name: "Sign in to turn on notifications" })).toBeVisible();
  });

  test("after signing out, signing back in sends the reminders up again", async ({ page }) => {
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    await addReminder(page, "Comes back");
    await expect.poll(() => server.reminders.size).toBe(1);
    await page.goto("/settings");
    await page.getByRole("region", { name: "Account" }).getByRole("button", { name: "Sign out" }).click();
    await expect.poll(() => server.reminders.size).toBe(0);

    await page.goto("/reminders");
    const sheet = await account(page, { create: false });
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => server.reminders.size).toBe(1);
    expect([...server.reminders.values()][0]).toMatchObject({ title: "Comes back" });
  });

  test("a sign-in the server no longer accepts is dropped and the person is asked to sign in again", async ({ page }) => {
    await turnOn(page);
    await expect(page.getByText("Notifications are on for this device.")).toBeVisible();
    server.devices.clear(); // e.g. the account was deleted on the server
    await page.getByRole("button", { name: "Send me a test" }).click();
    await expect(page.getByRole("button", { name: "Sign in to turn on notifications" })).toBeVisible();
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
  await expect(tiles.getByRole("link")).toHaveCount(6); // the grid; the Brain is the circle above it
  for (const name of ["Expenses", "Subscriptions", "Fitness", "Medication", "Reminders", "Journal"]) await expect(tiles.getByRole("link", { name })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Brain" })).toBeVisible();
  await tiles.getByRole("link", { name: /Reminders/ }).click();
  await expect(page).toHaveURL(/\/reminders$/);

  // The Home screen is the modules and nothing else: no extra buttons.
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Quick add" })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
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
    await page.getByRole("button", { name: "Sign in to turn on notifications" }).click();
    await check("sign-in sheet");
    await page.getByRole("button", { name: "Create an account instead" }).click();
    await check("create-account sheet");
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
    expect(scrollWidth, `${path} scrolls sideways: ${await overflowers(page)}`).toBeLessThanOrEqual(clientWidth);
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
