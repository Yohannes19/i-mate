import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type JournalEntry, type PersonalOSDB } from "@/core/db";
import { deleteEntry, listEntries, moodWord, restoreEntry, saveEntry, validateEntry } from "./repo";
import { averageMood, moodSeries, writingStreak } from "./stats";

const TODAY = "2026-12-03";
const e = (date: string, mood: 1 | 2 | 3 | 4 | 5, text = ""): JournalEntry => ({ date, mood, text, updatedAt: 1 });

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

describe("validation", () => {
  it("accepts a mood with no text, and trims the text", () => {
    expect(validateEntry({ date: TODAY, mood: 4, text: "  a good day \r\n" }, TODAY)).toMatchObject({ mood: 4, text: "a good day" });
    expect(validateEntry({ date: TODAY, mood: 3, text: "" }, TODAY).text).toBe("");
  });
  it.each([
    ["no mood", { mood: null }, /how the day was/],
    ["mood 0", { mood: 0 }, /how the day was/],
    ["mood 6", { mood: 6 }, /how the day was/],
    ["mood 2.5", { mood: 2.5 }, /how the day was/],
    ["a future day", { date: "2026-12-04" }, /hasn't happened/],
    ["a fake date", { date: "2026-02-31" }, /valid date/],
    ["a huge text", { text: "x".repeat(5001) }, /under 5000/],
  ])("rejects %s", (_n, over, message) => {
    expect(() => validateEntry({ date: TODAY, mood: 3, text: "", ...over }, TODAY)).toThrow(message);
  });
});

describe("saving", () => {
  it("keeps one entry per day: saving again replaces it", async () => {
    await saveEntry({ date: TODAY, mood: 2, text: "first" }, TODAY, 1, db);
    await saveEntry({ date: TODAY, mood: 5, text: "second" }, TODAY, 2, db);
    expect(await db.journal.count()).toBe(1);
    expect(await db.journal.get(TODAY)).toMatchObject({ mood: 5, text: "second", updatedAt: 2 });
  });
  it("lists newest first; delete returns the entry for Undo", async () => {
    await db.journal.bulkAdd([e("2026-12-01", 3), e("2026-12-03", 4), e("2026-12-02", 5)]);
    expect((await listEntries(db)).map((x) => x.date)).toEqual(["2026-12-03", "2026-12-02", "2026-12-01"]);
    const gone = await deleteEntry("2026-12-02", db);
    expect(await db.journal.count()).toBe(2);
    await restoreEntry(gone!, db);
    expect(await db.journal.count()).toBe(3);
    expect(await deleteEntry("2020-01-01", db)).toBeUndefined();
  });
  it("names moods", () => {
    expect([1, 2, 3, 4, 5].map(moodWord)).toEqual(["Rough", "Low", "Okay", "Good", "Great"]);
  });
});

describe("stats", () => {
  const entries = [e("2026-12-03", 5), e("2026-12-02", 3), e("2026-11-20", 1)];
  it("builds a series with gaps as null", () => {
    expect(moodSeries(entries, TODAY, 3)).toEqual([
      { date: "2026-12-01", mood: null },
      { date: "2026-12-02", mood: 3 },
      { date: "2026-12-03", mood: 5 },
    ]);
  });
  it("averages only days with an entry, to one decimal; none gives null", () => {
    expect(averageMood(entries, TODAY, 7)).toBe(4);
    expect(averageMood([e("2026-12-03", 4), e("2026-12-02", 3), e("2026-12-01", 3)], TODAY, 7)).toBe(3.3);
    expect(averageMood([], TODAY, 7)).toBeNull();
  });
  it("counts the writing streak, alive until today is over", () => {
    expect(writingStreak(entries, TODAY)).toBe(2);
    expect(writingStreak([e("2026-12-02", 3), e("2026-12-01", 3)], TODAY)).toBe(2);
    expect(writingStreak([e("2026-11-30", 3)], TODAY)).toBe(0);
  });
});
