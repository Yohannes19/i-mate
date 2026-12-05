import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type JournalEntry, type PersonalOSDB } from "@/core/db";
import type { Digest } from "../insights";
import { compareMood, computePatterns, describeMoodLink } from "./correlate";
import { buildContext, CONTEXT_MAX, localAnswer } from "./engine";

const TODAY = "2026-12-05";
const e = (date: string, mood: 1 | 2 | 3 | 4 | 5): JournalEntry => ({ date, mood, text: "", updatedAt: 1 });
const days = (from: number, n: number) => Array.from({ length: n }, (_, i) => `2026-11-${String(from + i).padStart(2, "0")}`);

describe("compareMood", () => {
  const active = new Set(days(1, 4));
  const entries = [...days(1, 4).map((d) => e(d, 5)), ...days(10, 4).map((d) => e(d, 3))];
  it("averages mood on active days against the others", () => {
    expect(compareMood(entries, active, TODAY)).toEqual({ with: 5, without: 3, withDays: 4, withoutDays: 4 });
  });
  it("needs at least 3 days on each side: a couple of days prove nothing", () => {
    expect(compareMood(entries.slice(0, 6), active, TODAY)).toBeNull(); // only 2 'without' days
    expect(compareMood([], active, TODAY)).toBeNull();
  });
  it("ignores entries outside the window", () => {
    const old = [...days(1, 4).map((d) => e(d, 5)), ...days(10, 4).map((d) => e(d, 1))];
    expect(compareMood(old, active, "2027-06-01", 30)).toBeNull();
  });
});

describe("describeMoodLink", () => {
  it("states a clear difference and says it isn't proof", () => {
    const text = describeMoodLink("work out", { with: 4.2, without: 3.1, withDays: 9, withoutDays: 12 });
    expect(text).toContain("higher on days you work out");
    expect(text).toContain("4.2 out of 5 across 9 days");
    expect(text).toContain("not proof of cause");
  });
  it("can be lower too", () => {
    expect(describeMoodLink("x", { with: 2, without: 4, withDays: 3, withoutDays: 3 })).toContain("lower");
  });
  it("says nothing about a small difference or no data", () => {
    expect(describeMoodLink("x", { with: 3.2, without: 3.0, withDays: 5, withoutDays: 5 })).toBeNull();
    expect(describeMoodLink("x", null)).toBeNull();
  });
});

describe("computePatterns across the real tables", () => {
  let db: PersonalOSDB;
  beforeEach(() => {
    db = createDatabase(`test-${Math.random()}`);
  });
  it("finds that mood is higher on workout days", async () => {
    await db.journal.bulkAdd([...days(1, 4).map((d) => e(d, 5)), ...days(10, 4).map((d) => e(d, 2))]);
    await db.workouts.bulkAdd(days(1, 4).map((date, i) => ({ id: `w${i}`, date, name: "Push", createdAt: 1 })));
    const found = await computePatterns(TODAY, db);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("work out");
  });
  it("finds nothing with too little data", async () => {
    await db.journal.add(e("2026-11-01", 5));
    expect(await computePatterns(TODAY, db)).toEqual([]);
  });
  it("counts focus days only from 25 minutes up", async () => {
    await db.journal.bulkAdd([...days(1, 4).map((d) => e(d, 5)), ...days(10, 4).map((d) => e(d, 2))]);
    await db.focusSessions.bulkAdd(days(1, 4).map((date, i) => ({ id: `f${i}`, date, minutes: 25, label: "", taskId: null, endedAt: 1 })));
    expect((await computePatterns(TODAY, db))[0]).toContain("focused work");
    await db.focusSessions.clear();
    await db.focusSessions.bulkAdd(days(1, 4).map((date, i) => ({ id: `g${i}`, date, minutes: 24, label: "", taskId: null, endedAt: 1 })));
    expect(await computePatterns(TODAY, db)).toEqual([]);
  });
});

const digests: Digest[] = [
  { id: "expenses", name: "Expenses", keywords: ["spend", "spent", "money"], facts: ["Spent €120.00 this month."] },
  { id: "habits", name: "Habits", keywords: ["habit", "habits", "streak"], facts: ["2 of 3 habits are done today."] },
  { id: "tasks", name: "Tasks", keywords: ["task", "tasks"], facts: [] },
];

describe("localAnswer", () => {
  it("answers about the module the question names", () => {
    const a = localAnswer("How much did I spend?", digests, []);
    expect(a).toContain("Spent €120.00");
    expect(a).not.toContain("habits");
  });
  it("can combine modules", () => {
    const a = localAnswer("money and my habit streak", digests, []);
    expect(a).toContain("Expenses");
    expect(a).toContain("Habits");
  });
  it("gives an overview of everything", () => {
    const a = localAnswer("Give me an overview of today", digests, ["a pattern"]);
    expect(a).toContain("Expenses");
    expect(a).toContain("Habits");
    expect(a).toContain("Tasks: nothing to report.");
    expect(a).toContain("a pattern");
  });
  it("explains when there are no patterns yet, rather than inventing one", () => {
    expect(localAnswer("any patterns?", digests, [])).toContain("Nothing clear yet");
  });
  it("says what it can do when it doesn't understand", () => {
    expect(localAnswer("what is the capital of France", digests, [])).toContain("I can answer questions about");
  });
});

describe("buildContext (what cloud mode sends)", () => {
  it("is plain text of module facts and patterns, with the date", () => {
    const text = buildContext(TODAY, digests, ["p1"]);
    expect(text).toContain("Today is 2026-12-05.");
    expect(text).toContain("## Expenses\n- Spent €120.00 this month.");
    expect(text).toContain("## Tasks\n- (nothing)");
    expect(text).toContain("## Patterns across modules\n- p1");
  });
  it("never exceeds the size the server accepts", () => {
    const big: Digest[] = [{ id: "x", name: "X", keywords: [], facts: ["y".repeat(CONTEXT_MAX * 2)] }];
    expect(buildContext(TODAY, big, []).length).toBeLessThanOrEqual(CONTEXT_MAX);
  });
});
