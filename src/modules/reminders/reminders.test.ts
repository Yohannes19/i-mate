import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB, type Reminder } from "@/core/db";
import { instantToWall, wallToInstant } from "@/core/zoned";
import {
  addReminder,
  deleteReminder,
  listReminders,
  markDone,
  queueAllForSync,
  restoreReminder,
  rollForward,
  shouldSync,
  skipNext,
  snooze,
  undoDone,
  updateReminder,
  validateReminder,
} from "./repo";
import {
  dayKey,
  formatWhen,
  groupReminders,
  instantToLocalInput,
  localInputToInstant,
  quickTimes,
  timeOfDay,
} from "./times";

const TZ = "Europe/Berlin";
const wall = (y: number, m: number, d: number, h = 0, min = 0) => wallToInstant({ year: y, month: m, day: d, hour: h, minute: min }, TZ);
// Thursday 3 Dec 2026, 10:00 in Berlin.
const NOW = wall(2026, 12, 3, 10);
const HOUR = 3600_000;

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

const input = (over: Partial<Parameters<typeof addReminder>[0]> = {}) => ({
  title: "Call mum", dueAt: NOW + 2 * HOUR, repeat: "none" as const, timezone: TZ, ...over,
});
const queued = async () => (await db.outbox.orderBy("id").toArray()).map((o) => `${o.kind}:${o.entityId}`);
const get = (id: string) => db.reminders.get(id) as Promise<Reminder>;

describe("validation", () => {
  it("cleans the title", () => {
    expect(validateReminder(input({ title: "  Call   mum " }), { now: NOW, isNew: true }).title).toBe("Call mum");
  });
  it.each([
    ["no title", { title: " " }, /title/],
    ["a very long title", { title: "x".repeat(121) }, /title/],
    ["a time in the past (for a new reminder)", { dueAt: NOW - HOUR }, /future/],
    ["no time", { dueAt: 0 }, /when/],
    ["a bad repeat", { repeat: "hourly" as never }, /often/],
    ["a bad time zone", { timezone: "Mars/Olympus" }, /time zone/],
  ])("rejects %s", (_n, over, message) => {
    expect(() => validateReminder(input(over), { now: NOW, isNew: true })).toThrow(message);
  });
  it("lets you edit a reminder whose time has passed", () => {
    expect(() => validateReminder(input({ dueAt: NOW - HOUR }), { now: NOW, isNew: false })).not.toThrow();
  });
});

describe("creating and changing", () => {
  it("saves locally first and queues the server change", async () => {
    const r = await addReminder(input(), NOW, db);
    expect(await get(r.id)).toMatchObject({ title: "Call mum", done: false, anchorDay: null });
    expect(await queued()).toEqual([`reminder.upsert:${r.id}`]);
  });

  it("remembers the day of the month for a monthly reminder", async () => {
    const r = await addReminder(input({ repeat: "monthly", dueAt: wall(2026, 12, 31, 9) }), NOW, db);
    expect(r.anchorDay).toBe(31);
  });

  it("keeps a link to something in another module", async () => {
    const r = await addReminder(input({ link: { module: "fitness", id: "w1" } }), NOW, db);
    expect((await get(r.id)).link).toEqual({ module: "fitness", id: "w1" });
  });

  it("an edit replaces the queued change instead of adding another", async () => {
    const r = await addReminder(input(), NOW, db);
    await updateReminder(r.id, input({ title: "Call dad" }), NOW, db);
    expect(await queued()).toEqual([`reminder.upsert:${r.id}`]);
    expect(JSON.parse((await db.outbox.toArray())[0].payload).title).toBe("Call dad");
  });

  it("will not edit something that is gone", async () => {
    await expect(updateReminder("nope", input(), NOW, db)).rejects.toThrow(/no longer exists/);
  });

  it("deleting queues a server delete, and Undo restores it exactly", async () => {
    const r = await addReminder(input(), NOW, db);
    const removed = await deleteReminder(r.id, db);
    expect(await db.reminders.count()).toBe(0);
    expect(await queued()).toEqual([`reminder.delete:${r.id}`]);
    await restoreReminder(removed!, NOW, db);
    expect(await get(r.id)).toEqual(r);
    expect(await queued()).toEqual([`reminder.upsert:${r.id}`]);
  });
});

describe("what the server is told about", () => {
  const base = (over: Partial<Reminder>): Reminder => ({
    id: "r", title: "t", dueAt: NOW + HOUR, repeat: "none", anchorDay: null, timezone: TZ, done: false, link: null, createdAt: 1, ...over,
  });
  it("a future one-off yes; a past one-off no (it would fire the instant it arrived)", () => {
    expect(shouldSync(base({}), NOW)).toBe(true);
    expect(shouldSync(base({ dueAt: NOW - HOUR }), NOW)).toBe(false);
  });
  it("a repeating reminder always, because it has a next time", () => {
    expect(shouldSync(base({ repeat: "daily", dueAt: NOW - HOUR }), NOW)).toBe(true);
  });
  it("a done reminder never", () => {
    expect(shouldSync(base({ done: true }), NOW)).toBe(false);
  });
  it("after pairing, only what can still fire is sent", async () => {
    await db.reminders.bulkAdd([
      base({ id: "future" }),
      base({ id: "past", dueAt: NOW - HOUR }),
      base({ id: "done", done: true }),
      base({ id: "daily", repeat: "daily", dueAt: NOW - HOUR }),
    ]);
    expect(await queueAllForSync(NOW, db)).toBe(2);
    expect((await queued()).sort()).toEqual(["reminder.upsert:daily", "reminder.upsert:future"]);
  });
});

describe("done, snooze and skip", () => {
  it("done cancels a one-off on the server and Undo brings it back", async () => {
    const r = await addReminder(input(), NOW, db);
    await markDone(r.id, NOW, db);
    expect((await get(r.id)).done).toBe(true);
    expect(await queued()).toEqual([`reminder.delete:${r.id}`]);
    await undoDone(r.id, NOW, db);
    expect((await get(r.id)).done).toBe(false);
    expect(await queued()).toEqual([`reminder.upsert:${r.id}`]);
  });

  it("'done' on a repeating reminder skips to the next time instead of ending it", async () => {
    const r = await addReminder(input({ repeat: "daily", dueAt: wall(2026, 12, 3, 18) }), NOW, db);
    await markDone(r.id, NOW, db);
    const after = await get(r.id);
    expect(after.done).toBe(false);
    expect(instantToWall(after.dueAt, TZ)).toMatchObject({ day: 4, hour: 18 });
  });

  it("snooze moves a one-off later, to a whole minute", async () => {
    const r = await addReminder(input({ dueAt: NOW + HOUR }), NOW + 30_000, db);
    await snooze(r.id, 10, NOW + 30_000, db);
    const after = await get(r.id);
    expect(after.dueAt).toBe(Math.ceil((NOW + 30_000 + 10 * 60_000) / 60_000) * 60_000);
    expect(after.dueAt % 60_000).toBe(0);
  });

  it("snooze revives a one-off that already passed", async () => {
    const old = { id: "old", title: "x", dueAt: NOW - HOUR, repeat: "none" as const, anchorDay: null, timezone: TZ, done: false, link: null, createdAt: 1 };
    await db.reminders.add(old);
    await snooze("old", 10, NOW, db);
    expect((await get("old")).dueAt).toBeGreaterThan(NOW);
    expect(await queued()).toEqual(["reminder.upsert:old"]);
  });

  it("will not snooze a repeating reminder (that would shift every future repeat)", async () => {
    const r = await addReminder(input({ repeat: "daily" }), NOW, db);
    const before = (await get(r.id)).dueAt;
    await snooze(r.id, 30, NOW, db);
    expect((await get(r.id)).dueAt).toBe(before);
  });

  it("moving a finished one-off into the future brings it back", async () => {
    const r = await addReminder(input(), NOW, db);
    await markDone(r.id, NOW, db);
    await updateReminder(r.id, input({ dueAt: NOW + 5 * HOUR }), NOW, db);
    expect((await get(r.id)).done).toBe(false);
  });
});

describe("rolling repeating reminders forward when the app opens", () => {
  it("advances a stale daily reminder to its next FUTURE time, matching what the server does", async () => {
    await db.reminders.add({ id: "d", title: "t", dueAt: wall(2026, 12, 1, 8), repeat: "daily", anchorDay: null, timezone: TZ, done: false, link: null, createdAt: 1 });
    expect(await rollForward(NOW, db)).toBe(1);
    expect(instantToWall((await get("d")).dueAt, TZ)).toMatchObject({ day: 4, hour: 8 });
    expect(await queued()).toEqual([]); // nothing to send: the server already did the same
  });
  it("leaves one-off, done and future reminders alone", async () => {
    await db.reminders.bulkAdd([
      { id: "a", title: "t", dueAt: NOW - HOUR, repeat: "none", anchorDay: null, timezone: TZ, done: false, link: null, createdAt: 1 },
      { id: "b", title: "t", dueAt: NOW + HOUR, repeat: "daily", anchorDay: null, timezone: TZ, done: false, link: null, createdAt: 1 },
    ]);
    expect(await rollForward(NOW, db)).toBe(0);
  });
  it("skip jumps over the next time", async () => {
    const r = await addReminder(input({ repeat: "weekly", dueAt: wall(2026, 12, 3, 18) }), NOW, db);
    await skipNext(r.id, NOW, db);
    expect(instantToWall((await get(r.id)).dueAt, TZ)).toMatchObject({ day: 10, hour: 18 });
  });
  it("lists by time", async () => {
    await addReminder(input({ title: "later", dueAt: NOW + 5 * HOUR }), NOW, db);
    await addReminder(input({ title: "soon", dueAt: NOW + HOUR }), NOW, db);
    expect((await listReminders(db)).map((r) => r.title)).toEqual(["soon", "later"]);
  });
});

describe("times and grouping", () => {
  it("reads the calendar day in the person's time zone, not UTC", () => {
    // 23:30 on 3 Dec in Berlin is 22:30 UTC: same day both ways. 00:30 on the 4th is 23:30 UTC on the 3rd.
    expect(dayKey(wall(2026, 12, 4, 0, 30), TZ)).toBe("2026-12-04");
    expect(dayKey(wall(2026, 12, 4, 0, 30), "UTC")).toBe("2026-12-03");
    expect(timeOfDay(wall(2026, 12, 3, 9, 5), TZ)).toBe("09:05");
  });

  it("labels times relative to now", () => {
    expect(formatWhen(wall(2026, 12, 3, 18, 30), NOW, TZ)).toBe("Today 18:30");
    expect(formatWhen(wall(2026, 12, 4, 9), NOW, TZ)).toBe("Tomorrow 09:00");
    expect(formatWhen(wall(2026, 12, 2, 9), NOW, TZ)).toBe("Yesterday 09:00");
    expect(formatWhen(wall(2026, 12, 12, 9), NOW, TZ)).toBe("Sat 12 Dec 09:00");
  });

  it("converts to and from the datetime-local field", () => {
    const t = wall(2026, 12, 3, 18, 30);
    expect(instantToLocalInput(t, TZ)).toBe("2026-12-03T18:30");
    expect(localInputToInstant("2026-12-03T18:30", TZ)).toBe(t);
    expect(localInputToInstant("2026-02-31T10:00", TZ)).toBeNull(); // not a real day
    expect(localInputToInstant("tomorrow", TZ)).toBeNull();
    expect(localInputToInstant("", TZ)).toBeNull();
  });

  it("offers one-tap times, and 'this evening' becomes tomorrow's once it is past 20:00", () => {
    const morning = quickTimes(NOW, TZ);
    expect(morning.map((q) => q.label)).toEqual(["In 1 hour", "This evening", "Tomorrow morning"]);
    expect(timeOfDay(morning[1].at, TZ)).toBe("20:00");
    expect(dayKey(morning[1].at, TZ)).toBe("2026-12-03");
    expect(timeOfDay(morning[2].at, TZ)).toBe("09:00");

    const lateNight = quickTimes(wall(2026, 12, 3, 22), TZ);
    expect(lateNight[1].label).toBe("Tomorrow evening");
    expect(dayKey(lateNight[1].at, TZ)).toBe("2026-12-04");
    expect(lateNight[0].at % 60_000).toBe(0);
  });

  it("sorts reminders into earlier, today, tomorrow, later and done", () => {
    const r = (id: string, dueAt: number, over: Partial<Reminder> = {}): Reminder => ({
      id, title: id, dueAt, repeat: "none", anchorDay: null, timezone: TZ, done: false, link: null, createdAt: 1, ...over,
    });
    const groups = groupReminders(
      [
        r("later", wall(2026, 12, 10, 9)),
        r("tomorrow", wall(2026, 12, 4, 9)),
        r("today-b", wall(2026, 12, 3, 20)),
        r("today-a", wall(2026, 12, 3, 12)),
        r("missed", wall(2026, 12, 3, 8)),
        r("finished", wall(2026, 12, 1, 8), { done: true }),
      ],
      NOW,
      TZ,
    );
    expect(groups.earlier.map((x) => x.id)).toEqual(["missed"]);
    expect(groups.today.map((x) => x.id)).toEqual(["today-a", "today-b"]);
    expect(groups.tomorrow.map((x) => x.id)).toEqual(["tomorrow"]);
    expect(groups.later.map((x) => x.id)).toEqual(["later"]);
    expect(groups.done.map((x) => x.id)).toEqual(["finished"]);
  });
});
