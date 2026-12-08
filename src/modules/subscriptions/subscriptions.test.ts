import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB, type Subscription } from "@/core/db";
import { addSubscription, deleteSubscription, listSubscriptions, restoreSubscription, setActive, updateSubscription, validateSubscription } from "./repo";
import { daysBetween, monthlyCents, nextRenewal, sortSubscriptions, totals } from "./stats";
import { runTool } from "../tools";
import "./tools";

const TODAY = "2026-12-08";
const sub = (over: Partial<Subscription> = {}): Subscription => ({ id: "s", name: "Netflix", amountCents: 1299, period: "monthly", anchorDate: "2026-12-20", active: true, createdAt: 1, ...over });

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

describe("next renewal", () => {
  it("is the anchor itself while it is today or ahead", () => {
    expect(nextRenewal(sub({ anchorDate: TODAY }), TODAY)).toBe(TODAY);
    expect(nextRenewal(sub({ anchorDate: "2027-01-02" }), TODAY)).toBe("2027-01-02");
  });
  it.each([
    ["monthly, this month already passed", "monthly", "2026-01-05", "2027-01-05"],
    ["monthly, still to come this month", "monthly", "2026-01-15", "2026-12-15"],
    ["monthly keeps the 31st where the month has it", "monthly", "2026-01-31", "2026-12-31"],
    ["monthly on the 31st falls back to the 28th in February", "monthly", "2026-12-31", "2026-12-31"],
    ["weekly steps by 7 days", "weekly", "2026-11-01", "2026-12-13"],
    ["weekly on the day itself is today", "weekly", "2026-12-01", "2026-12-08"],
    ["yearly", "yearly", "2024-03-10", "2027-03-10"],
    ["yearly, later this year", "yearly", "2020-12-25", "2026-12-25"],
  ] as const)("%s", (_n, period, anchor, expected) => {
    expect(nextRenewal({ period, anchorDate: anchor }, TODAY)).toBe(expected);
  });
  it("clamps the 31st to the last day of a short month", () => {
    expect(nextRenewal({ period: "monthly", anchorDate: "2026-01-31" }, "2027-02-10")).toBe("2027-02-28");
    expect(nextRenewal({ period: "monthly", anchorDate: "2026-01-31" }, "2027-03-01")).toBe("2027-03-31");
  });
  it("a leap-day yearly renews on 28 Feb in other years", () => {
    expect(nextRenewal({ period: "yearly", anchorDate: "2024-02-29" }, "2026-12-08")).toBe("2027-02-28");
  });
  it("counts days between dates across month and year ends", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-12-08", "2026-12-08")).toBe(0);
  });
});

describe("totals", () => {
  it("converts weekly and yearly to a monthly figure and adds up the active ones only", () => {
    const subs = [sub({ amountCents: 1000 }), sub({ id: "y", period: "yearly", amountCents: 12000 }), sub({ id: "w", period: "weekly", amountCents: 300 }), sub({ id: "p", active: false, amountCents: 99999 })];
    expect(monthlyCents(subs[1])).toBe(1000);
    expect(monthlyCents(subs[2])).toBe(1300);
    expect(totals(subs)).toEqual({ monthlyCents: 3300, yearlyCents: 12000 + 12000 + 15600, activeCount: 3 });
  });
  it("is zero with nothing", () => {
    expect(totals([])).toEqual({ monthlyCents: 0, yearlyCents: 0, activeCount: 0 });
  });
  it("sorts active first, by next charge", () => {
    const a = sub({ id: "a", name: "A", anchorDate: "2026-12-25" });
    const b = sub({ id: "b", name: "B", anchorDate: "2026-12-10" });
    const c = sub({ id: "c", name: "C", anchorDate: "2026-12-09", active: false });
    expect(sortSubscriptions([a, c, b], TODAY).map((s) => s.id)).toEqual(["b", "a", "c"]);
  });
});

describe("saving", () => {
  const input = { name: "  Gym  ", amountCents: 2500, period: "monthly" as const, anchorDate: "2026-12-01" };
  it("trims the name and starts active", async () => {
    const s = await addSubscription(input, db);
    expect(s).toMatchObject({ name: "Gym", active: true });
    expect(await listSubscriptions(db)).toHaveLength(1);
  });
  it.each([
    ["an empty name", { name: "  " }, /name/],
    ["a long name", { name: "x".repeat(41) }, /under 40/],
    ["a zero price", { amountCents: 0 }, /greater than zero/],
    ["a fractional price", { amountCents: 10.5 }, /greater than zero/],
    ["an unknown period", { period: "daily" }, /how often/],
    ["a fake date", { anchorDate: "2026-02-31" }, /valid date/],
  ])("rejects %s", (_n, over, message) => {
    expect(() => validateSubscription({ ...input, ...over } as never)).toThrow(message);
  });
  it("edits, pauses, and deletes with Undo", async () => {
    const s = await addSubscription(input, db);
    await updateSubscription(s.id, { ...input, amountCents: 3000 }, db);
    await setActive(s.id, false, db);
    expect(await db.subscriptions.get(s.id)).toMatchObject({ amountCents: 3000, active: false });
    const gone = await deleteSubscription(s.id, db);
    expect(await db.subscriptions.count()).toBe(0);
    await restoreSubscription(gone!, db);
    expect(await db.subscriptions.count()).toBe(1);
    await expect(updateSubscription("nope", input, db)).rejects.toThrow(/no longer exists/);
  });
});

describe("the get_subscriptions tool", () => {
  it("returns formatted totals and the next charge without the model doing any arithmetic", async () => {
    await db.subscriptions.bulkAdd([sub({ id: "1", anchorDate: "2026-12-10" }), sub({ id: "2", name: "Paused", active: false })]);
    const out = await runTool("get_subscriptions", {}, { today: TODAY, now: 0, db });
    expect(out).toMatchObject({ ok: true, value: { active_count: 1, total_per_month_cents: 1299, total_per_month: "€12.99" } });
    const first = (out as { ok: true; value: { subscriptions: Record<string, unknown>[] } }).value.subscriptions[0];
    expect(first).toMatchObject({ name: "Netflix", next_charge: "2026-12-10", days_until_next_charge: 2, active: true });
  });
});
