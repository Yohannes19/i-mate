import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { SyncChange } from "./api";
import { createDatabase, type Expense, type JournalEntry, type PersonalOSDB } from "./db";
import { disableSync, enableSync, fingerprint, getSyncState, hasPreSyncCopy, inspectCloud, pull, push, restorePreSync, runSync, scan, stableStringify } from "./sync";

/** The server, in memory, following the same rules as the Worker: a change older than what it holds is ignored. */
class FakeCloud {
  rows = new Map<string, SyncChange & { seq: number }>();
  seq = 0;
  pushes = 0;
  send = async (_token: string, changes: SyncChange[]) => {
    this.pushes++;
    for (const c of changes) {
      const k = `${c.table}|${c.id}`;
      const existing = this.rows.get(k);
      if (existing && c.updatedAt < existing.updatedAt) continue;
      this.rows.set(k, { ...structuredClone(c), seq: ++this.seq });
    }
    return { applied: changes.length, cursor: this.seq };
  };
  fetch = async (_token: string, since: number) => {
    const all = [...this.rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
    const page = all.slice(0, 2); // tiny pages, to exercise paging
    return { changes: structuredClone(page), cursor: page.length ? page[page.length - 1].seq : since, more: all.length > page.length };
  };
}

const expense = (id: string, over: Partial<Expense> = {}): Expense => ({ id, amountCents: 350, category: "food", note: "", date: "2026-12-03", createdAt: 1, ...over });
const entry = (date: string, over: Partial<JournalEntry> = {}): JournalEntry => ({ date, mood: 4, text: "fine", updatedAt: 1, ...over });

let cloud: FakeCloud;
let phone: PersonalOSDB;
let laptop: PersonalOSDB;
beforeEach(() => {
  cloud = new FakeCloud();
  phone = createDatabase(`phone-${Math.random()}`);
  laptop = createDatabase(`laptop-${Math.random()}`);
});

/** One full round on one device, at a chosen time. */
async function round(d: PersonalOSDB, at: number) {
  await scan(d, at);
  const pulled = await pull(d, "t", cloud.fetch);
  await push(d, "t", cloud.send);
  return pulled;
}

describe("noticing changes", () => {
  it("a record's fingerprint doesn't depend on key order, but does depend on content", () => {
    expect(fingerprint({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(fingerprint({ b: { d: [1, 2], c: 2 }, a: 1 }));
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
    expect(stableStringify({ b: undefined, a: 1 })).toBe('{"a":1}');
  });

  it("marks new and changed records, ignores untouched ones, and notices deletions and Undo", async () => {
    await phone.expenses.bulkAdd([expense("e1"), expense("e2")]);
    expect(await scan(phone, 100)).toBe(2);
    await phone.syncMeta.toCollection().modify({ dirty: false });
    expect(await scan(phone, 200)).toBe(0); // nothing changed
    await phone.expenses.update("e1", { amountCents: 999 });
    expect(await scan(phone, 300)).toBe(1);
    await phone.expenses.delete("e2");
    expect(await scan(phone, 400)).toBe(1); // only e2 is new news: e1 was already noticed at 300
    expect(await phone.syncMeta.get("expenses|e2")).toMatchObject({ deleted: true, dirty: true, updatedAt: 400 });
    await phone.expenses.add(expense("e2")); // Undo
    await scan(phone, 500);
    expect(await phone.syncMeta.get("expenses|e2")).toMatchObject({ deleted: false, dirty: true, updatedAt: 500 });
  });

  it("never looks at this device's own login or sync settings", async () => {
    await phone.settings.bulkPut([
      { key: "apiToken", value: "SECRET-TOKEN" },
      { key: "syncCursor", value: 5 },
      { key: "monthlyBudgetCents", value: 30000 },
    ]);
    await scan(phone, 1);
    expect((await phone.syncMeta.toArray()).map((m) => m.k)).toEqual(["settings|monthlyBudgetCents"]);
  });
});

describe("two devices", () => {
  it("a new device gets everything, across kinds of record", async () => {
    await phone.expenses.add(expense("e1"));
    await phone.journal.add(entry("2026-12-03"));
    await phone.medications.add({ id: "m1", name: "Iron", dose: "", perDay: 1, active: true, createdAt: 1 });
    await phone.settings.put({ key: "monthlyBudgetCents", value: 30000 });
    await phone.settings.put({ key: "apiToken", value: "SECRET-TOKEN" });
    await round(phone, 100);
    await round(laptop, 200);
    expect(await laptop.expenses.toArray()).toEqual([expense("e1")]);
    expect(await laptop.journal.toArray()).toEqual([entry("2026-12-03")]);
    expect(await laptop.medications.count()).toBe(1);
    expect(await laptop.settings.toArray()).toEqual([{ key: "monthlyBudgetCents", value: 30000 }, { key: "syncCursor", value: expect.any(Number) }]);
    expect(JSON.stringify([...cloud.rows.values()])).not.toContain("SECRET-TOKEN");
  });

  it("the cursor moves on, so the next round fetches only what is new", async () => {
    await phone.expenses.bulkAdd([expense("e1"), expense("e2"), expense("e3")]);
    await round(phone, 100);
    await round(laptop, 200);
    const before = (await laptop.settings.get("syncCursor"))?.value;
    expect(before).toBe(cloud.seq);
    expect((await pull(laptop, "t", cloud.fetch)).applied).toBe(0);
    await phone.expenses.add(expense("e4"));
    await round(phone, 300);
    expect((await pull(laptop, "t", cloud.fetch)).applied).toBe(1);
  });

  it("the later edit wins on both devices", async () => {
    await phone.expenses.add(expense("e1", { note: "original" }));
    await round(phone, 100);
    await round(laptop, 110);
    await phone.expenses.update("e1", { note: "from phone" });
    await laptop.expenses.update("e1", { note: "from laptop" });
    await round(phone, 200); // the phone edited first...
    await round(laptop, 300); // ...the laptop later
    await round(phone, 400);
    expect((await phone.expenses.get("e1"))?.note).toBe("from laptop");
    expect((await laptop.expenses.get("e1"))?.note).toBe("from laptop");
  });

  it("an offline edit made before another device's edit does not overwrite it", async () => {
    await phone.expenses.add(expense("e1", { note: "original" }));
    await round(phone, 100);
    await round(laptop, 110);
    await laptop.expenses.update("e1", { note: "laptop, offline" });
    await scan(laptop, 150); // noticed at 150, but not sent: no signal
    await phone.expenses.update("e1", { note: "phone, later" });
    await round(phone, 200);
    await round(laptop, 300); // reconnects
    expect((await laptop.expenses.get("e1"))?.note).toBe("phone, later");
  });

  it("this device's newer, unsent edit is not overwritten by an older server copy", async () => {
    await phone.expenses.add(expense("e1", { note: "original" }));
    await round(phone, 100);
    await round(laptop, 110);
    await phone.expenses.update("e1", { note: "phone edit" });
    await round(phone, 200);
    await laptop.expenses.update("e1", { note: "laptop edit, newest" });
    await round(laptop, 500);
    expect((await laptop.expenses.get("e1"))?.note).toBe("laptop edit, newest");
    await round(phone, 600);
    expect((await phone.expenses.get("e1"))?.note).toBe("laptop edit, newest");
  });

  it("a deletion spreads, and an older offline edit cannot bring the record back", async () => {
    await phone.expenses.add(expense("e1"));
    await round(phone, 100);
    await round(laptop, 110);
    await laptop.expenses.update("e1", { note: "edited offline" });
    await scan(laptop, 150);
    await phone.expenses.delete("e1");
    await round(phone, 200);
    await round(laptop, 300);
    expect(await laptop.expenses.count()).toBe(0);
    await round(phone, 400);
    expect(await phone.expenses.count()).toBe(0);
  });

  it("a second round with no changes sends nothing", async () => {
    await phone.expenses.add(expense("e1"));
    await round(phone, 100);
    const pushes = cloud.pushes;
    await round(phone, 200);
    expect(cloud.pushes).toBe(pushes);
  });
});

describe("what comes from the server is not trusted", () => {
  it("skips malformed records, unknown kinds and device-only settings, and applies the good ones", async () => {
    const put = (table: string, id: string, data: Record<string, unknown> | null, deleted = false) =>
      cloud.rows.set(`${table}|${id}`, { table, id, updatedAt: 5, deleted, data, seq: ++cloud.seq });
    put("expenses", "good", { ...expense("good") });
    put("expenses", "bad-amount", { ...expense("bad-amount"), amountCents: -5 });
    put("expenses", "wrong-key", { ...expense("someone-else") });
    put("passwords", "p1", { id: "p1" });
    put("settings", "apiToken", { key: "apiToken", value: "evil" });
    put("journal", "2026-02-31", { ...entry("2026-02-31") });
    const result = await pull(laptop, "t", cloud.fetch);
    expect(result).toMatchObject({ applied: 1, skipped: 5 });
    expect((await laptop.expenses.toArray()).map((e) => e.id)).toEqual(["good"]);
    expect(await laptop.settings.get("apiToken")).toBeUndefined();
    expect(await laptop.journal.count()).toBe(0);
  });

  it("tells the app which reminders sync changed, so notifications can follow", async () => {
    cloud.rows.set("reminders|r1", { table: "reminders", id: "r1", updatedAt: 5, deleted: false, seq: ++cloud.seq, data: { id: "r1", title: "x", dueAt: 1, repeat: "none", anchorDay: null, timezone: "UTC", done: false, link: null, createdAt: 1 } });
    cloud.rows.set("reminders|r2", { table: "reminders", id: "r2", updatedAt: 5, deleted: true, seq: ++cloud.seq, data: null });
    expect(await pull(laptop, "t", cloud.fetch)).toMatchObject({ reminderUpserts: true, deletedReminderIds: ["r2"] });
  });
});

describe("turning it on", () => {
  it("looks first: is there already data in the cloud?", async () => {
    expect(await inspectCloud("t", cloud.fetch)).toEqual({ hasData: false });
    await phone.expenses.add(expense("e1"));
    await round(phone, 100);
    expect(await inspectCloud("t", cloud.fetch)).toEqual({ hasData: true });
  });

  it("replacing keeps a copy of this device's data, which can be put back", async () => {
    await laptop.expenses.add(expense("mine", { note: "only on the laptop" }));
    await laptop.settings.put({ key: "apiToken", value: "KEEP-ME" });
    await phone.expenses.add(expense("theirs"));
    await round(phone, 100);
    // The Worker isn't reachable in a unit test, so only the local part of "enable" is exercised here.
    await enableSync(laptop, "me@example.test", "replace").catch(() => {});
    expect((await laptop.expenses.toArray()).map((e) => e.id)).toEqual([]); // cleared, waiting for the pull
    expect(await laptop.settings.get("apiToken")).toMatchObject({ value: "KEEP-ME" }); // the login survives
    expect(await laptop.settings.get("syncEnabled")).toMatchObject({ value: 1 });
    expect(await hasPreSyncCopy(laptop)).toBe(true);

    expect(await restorePreSync(laptop)).toBe(true);
    expect((await laptop.expenses.toArray()).map((e) => e.id)).toEqual(["mine"]);
    expect(await hasPreSyncCopy(laptop)).toBe(false);
    expect(await restorePreSync(laptop)).toBe(false);
  });

  it("turning it off forgets what was seen and the sync settings, and keeps the data", async () => {
    await laptop.expenses.add(expense("e1"));
    await laptop.settings.bulkPut([{ key: "syncEnabled", value: 1 }, { key: "syncAccount", value: "me@example.test" }]);
    await scan(laptop, 1);
    await disableSync(laptop);
    expect(await laptop.syncMeta.count()).toBe(0);
    expect(await laptop.settings.get("syncEnabled")).toBeUndefined();
    expect(await laptop.expenses.count()).toBe(1);
    expect(getSyncState().status).toBe("off");
  });
});

describe("a run refuses to start in the wrong situation", () => {
  it("does nothing when sync is off", async () => {
    expect((await runSync(laptop)).status).toBe("off");
  });
  it("asks to sign in when there is no login", async () => {
    await laptop.settings.bulkPut([{ key: "syncEnabled", value: 1 }, { key: "syncAccount", value: "me@example.test" }]);
    expect((await runSync(laptop)).status).toBe("signed-out");
  });
  it("never sends one person's records to a different account signed in on the same device", async () => {
    await laptop.expenses.add(expense("e1"));
    await laptop.settings.bulkPut([
      { key: "syncEnabled", value: 1 },
      { key: "syncAccount", value: "me@example.test" },
      { key: "apiToken", value: "t" },
      { key: "accountEmail", value: "someone-else@example.test" },
    ]);
    expect((await runSync(laptop)).status).toBe("other-account");
    expect(await laptop.syncMeta.count()).toBe(0); // it didn't even scan
  });
});
