import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB } from "@/core/db";
import { seedPlanIfNeeded, listPlanDays } from "../fitness/plan";
import { declarations, listTools, runTool, type ToolContext } from "../tools";
import "./allTools";

const TODAY = "2026-12-05"; // a Saturday
const NOW = new Date(2026, 11, 5, 10, 0, 0).getTime();
let db: PersonalOSDB;
let ctx: ToolContext;

beforeEach(async () => {
  db = createDatabase(`test-${Math.random()}`);
  ctx = { today: TODAY, now: NOW, db };
});

const run = async (name: string, args: unknown = {}) => {
  const out = await runTool(name, args, ctx);
  if (!out.ok) throw new Error(`${name} failed: ${out.error}`);
  return out.value as Record<string, any>;
};
const fails = async (name: string, args: unknown) => {
  const out = await runTool(name, args, ctx);
  expect(out.ok).toBe(false);
  return (out as { error: string }).error;
};

async function seedMoney() {
  await db.expenses.bulkAdd([
    { id: "e1", amountCents: 1250, category: "food", note: "SECRET lunch with Anna", date: "2026-12-03", createdAt: 1 },
    { id: "e2", amountCents: 6000, category: "bills", note: "", date: "2026-12-01", createdAt: 2 },
    { id: "e3", amountCents: 20000, category: "home", note: "", date: "2026-12-04", createdAt: 3 },
    { id: "e4", amountCents: 840, category: "food", note: "", date: "2026-11-30", createdAt: 4 },
  ]);
  await db.settings.put({ key: "monthlyBudgetCents", value: 30000 });
}

describe("the tool list", () => {
  it("offers the eleven tools, each with a description and a parameter schema", () => {
    const names = listTools().map((t) => t.name).sort();
    expect(names).toEqual(["compare_mood_workout_days", "get_budget_status", "get_exercise_progress", "get_medications", "get_mood", "get_plan_progress", "get_reminders", "get_spending", "get_subscriptions", "get_workouts", "list_expenses"]);
    for (const d of declarations()) {
      expect(d.name).toMatch(/^[a-z][a-z0-9_]{0,39}$/); // what the server accepts
      expect(d.description.length).toBeGreaterThan(20);
      expect(d.description.length).toBeLessThanOrEqual(500);
      expect(d.parameters).toMatchObject({ type: "object" });
    }
    expect(JSON.stringify(declarations()).length).toBeLessThan(9000); // the server's limit
    expect(declarations().length).toBeLessThanOrEqual(12);
  });

  it("every tool is read-only: running all of them changes nothing", async () => {
    await seedMoney();
    await seedPlanIfNeeded(db);
    const snapshot = async () => JSON.stringify(await Promise.all([db.expenses, db.workouts, db.sets, db.settings, db.reminders, db.journal, db.planDays, db.outbox].map((t) => t.toArray())));
    const before = await snapshot();
    for (const tool of listTools()) await runTool(tool.name, { exercise: "Squat" }, ctx);
    expect(await snapshot()).toBe(before);
  });
});

describe("how a bad call is handled", () => {
  it("an unknown tool comes back as an error naming the real ones", async () => {
    const error = await fails("delete_everything", {});
    expect(error).toContain('no tool called "delete_everything"');
    expect(error).toContain("get_spending");
  });
  it("arguments that aren't an object are treated as none", async () => {
    expect((await run("get_spending", "nonsense")).month).toBe("2026-12");
    expect((await run("get_spending", null)).month).toBe("2026-12");
    expect((await run("get_spending", [1, 2])).month).toBe("2026-12");
  });
  it("a tool that crashes says only 'failed', never internals", async () => {
    const broken = { ...ctx, db: null as unknown as PersonalOSDB };
    const out = await runTool("get_spending", {}, broken);
    expect(out).toEqual({ ok: false, error: "That lookup failed." });
  });
});

describe("spending", () => {
  beforeEach(seedMoney);

  it("totals a month with an exact breakdown, biggest first, in cents and euros", async () => {
    const r = await run("get_spending", { month: "2026-12" });
    expect(r).toMatchObject({ month: "2026-12", total: "€272.50", total_cents: 27250, expense_count: 3 });
    expect(r.by_category.map((c: any) => [c.category, c.total_cents])).toEqual([["Home", 20000], ["Bills", 6000], ["Food", 1250]]);
  });
  it("defaults to the current month, and can look at another", async () => {
    expect((await run("get_spending")).total_cents).toBe(27250);
    expect((await run("get_spending", { month: "2026-11" })).total_cents).toBe(840);
    expect((await run("get_spending", { month: "2020-01" })).total_cents).toBe(0);
  });
  it("can be limited to one category, ignoring capitals", async () => {
    expect(await run("get_spending", { category: "FOOD" })).toMatchObject({ category: "food", total_cents: 1250, expense_count: 1 });
  });
  it.each([["month", { month: "December" }], ["month", { month: "2026-13" }], ["month", { month: 202612 }], ["category", { category: "cars" }]])("rejects a bad %s with a message the model can act on", async (_n, args) => {
    const error = await fails("get_spending", args);
    expect(error).toMatch(/must (look like|be one of)/);
  });
  it("budget status says what is left, and when it is exceeded", async () => {
    expect(await run("get_budget_status")).toMatchObject({ budget: "€300.00", spent: "€272.50", left: "€27.50", over_budget: false, percent_used: 91 });
    await db.settings.put({ key: "monthlyBudgetCents", value: 20000 });
    expect(await run("get_budget_status")).toMatchObject({ over_budget: true, over_by: "€72.50", left: "€0.00" });
    await db.settings.delete("monthlyBudgetCents");
    expect(await run("get_budget_status")).toMatchObject({ budget: null, note: "No monthly budget is set." });
  });
  it("lists expenses newest first or largest first, with a clamped limit", async () => {
    expect((await run("list_expenses")).expenses.map((e: any) => e.amount_cents)).toEqual([20000, 1250, 6000]);
    expect((await run("list_expenses", { sort: "largest", limit: 1 })).expenses).toEqual([{ date: "2026-12-04", amount: "€200.00", amount_cents: 20000, category: "Home" }]);
    expect((await run("list_expenses", { limit: 9999 })).shown).toBe(3);
    expect((await run("list_expenses", { limit: -5 })).shown).toBe(1);
    expect((await run("list_expenses", { limit: "2" })).shown).toBe(2); // models sometimes send numbers as text
    expect(await fails("list_expenses", { limit: "many" })).toMatch(/must be a number/);
  });
  it("never reveals the notes people wrote", async () => {
    for (const name of ["get_spending", "list_expenses", "get_budget_status"]) expect(JSON.stringify(await run(name))).not.toContain("SECRET");
  });
});

describe("fitness", () => {
  beforeEach(async () => {
    await db.workouts.bulkAdd([
      { id: "w1", date: "2026-11-20", name: "Old", createdAt: 1 },
      { id: "w2", date: "2026-12-01", name: "Push", createdAt: 2 },
      { id: "w3", date: "2026-12-03", name: "Legs", createdAt: 3 },
    ]);
    await db.sets.bulkAdd([
      { id: "s1", workoutId: "w2", exercise: "Bench press", reps: 8, weightGrams: 60000, createdAt: 10 },
      { id: "s2", workoutId: "w2", exercise: "Bench press", reps: 8, weightGrams: 62500, createdAt: 11 },
      { id: "s3", workoutId: "w3", exercise: "Squat", reps: 5, weightGrams: 100000, createdAt: 12 },
      { id: "s4", workoutId: "w1", exercise: "Bench press", reps: 8, weightGrams: 55000, createdAt: 13 },
    ]);
  });

  it("lists recent workouts with sets and volume, only within the window", async () => {
    const r = await run("get_workouts", { days_back: 14 });
    expect(r).toMatchObject({ from: "2026-11-22", to: TODAY, workout_count: 2 });
    expect(r.workouts[0]).toEqual({ date: "2026-12-03", name: "Legs", exercises: 1, sets: 1, volume_kg: 500 });
    expect(r.workouts[1]).toMatchObject({ name: "Push", sets: 2, volume_kg: 980 });
    expect((await run("get_workouts", { days_back: 90 })).workout_count).toBe(3);
    expect((await run("get_workouts", { days_back: 0 })).from).toBe(TODAY); // clamped to 1 day
  });
  it("tracks one exercise: best set, recent estimated maxes, record flag", async () => {
    const r = await run("get_exercise_progress", { exercise: "bench PRESS" });
    expect(r).toMatchObject({ found: true, exercise: "Bench press", workouts_with_it: 2, latest_is_new_record: true });
    expect(r.best_set).toMatchObject({ weight_kg: "62.5", reps: 8 });
    expect(r.recent.map((p: any) => p.date)).toEqual(["2026-11-20", "2026-12-01"]);
  });
  it("an exercise never logged says so and lists what has been", async () => {
    const r = await run("get_exercise_progress", { exercise: "Deadlift" });
    expect(r).toMatchObject({ found: false });
    expect(r.exercises_logged).toEqual(expect.arrayContaining(["Bench press", "Squat"]));
    expect(await fails("get_exercise_progress", {})).toMatch(/exercise is required/);
  });
  it("shows the weekly plan and this week's progress", async () => {
    expect(await run("get_plan_progress")).toMatchObject({ plan: false });
    await seedPlanIfNeeded(db);
    const [first] = await listPlanDays(db);
    await db.workouts.add({ id: "w4", date: "2026-12-02", name: "Upper A", createdAt: 9, planDayId: first.id });
    const r = await run("get_plan_progress");
    expect(r).toMatchObject({ plan: true, week_starts: "2026-11-30", done: 1, total: 4, next_up: "Lower A" });
    expect(r.days[0]).toMatchObject({ name: "Upper A", done_this_week: true, done_on: "2026-12-02" });
    expect(r.days[0].exercises).toContain("Bench press 4x8");
    expect(r.days[1].done_this_week).toBe(false);
  });
});

describe("reminders, mood and the connection between them", () => {
  it("lists upcoming and missed reminders", async () => {
    const base = { anchorDay: null, timezone: "Europe/Berlin", done: false, link: null, createdAt: 1 };
    await db.reminders.bulkAdd([
      { ...base, id: "r1", title: "Call the dentist", dueAt: NOW + 3 * 3600_000, repeat: "none" },
      { ...base, id: "r2", title: "Pay rent", dueAt: NOW - 3 * 3600_000, repeat: "monthly" },
    ]);
    const up = await run("get_reminders");
    expect(up).toMatchObject({ scope: "upcoming", count: 1 });
    expect(up.reminders[0]).toMatchObject({ title: "Call the dentist", repeats: "Doesn't repeat" });
    expect((await run("get_reminders", { scope: "missed" })).reminders[0]).toMatchObject({ title: "Pay rent", repeats: "Every month" });
    expect(await fails("get_reminders", { scope: "all" })).toMatch(/must be one of: upcoming, missed/);
  });

  it("gives mood by day with the average, and never the diary text", async () => {
    await db.journal.bulkAdd([
      { date: "2026-12-05", mood: 4, text: "SECRET my private diary", updatedAt: 1 },
      { date: "2026-12-04", mood: 2, text: "SECRET more", updatedAt: 1 },
      { date: "2026-11-01", mood: 5, text: "SECRET old", updatedAt: 1 },
    ]);
    const r = await run("get_mood", { days_back: 7 });
    expect(r).toMatchObject({ entries_written: 2, average_mood: 3, writing_streak_days: 2 });
    expect(r.days).toEqual([{ date: "2026-12-05", mood: 4, mood_word: "Good" }, { date: "2026-12-04", mood: 2, mood_word: "Low" }]);
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });

  it("compares mood on workout days with other days, and says when there isn't enough data", async () => {
    expect(await run("compare_mood_workout_days")).toMatchObject({ enough_data: false });
    const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;
    await db.journal.bulkAdd([1, 2, 3, 4].map((n) => ({ date: day(n), mood: 5 as const, text: "", updatedAt: 1 })).concat([10, 11, 12, 13].map((n) => ({ date: day(n), mood: 2 as never, text: "", updatedAt: 1 }))));
    await db.workouts.bulkAdd([1, 2, 3, 4].map((n) => ({ id: `w${n}`, date: day(n), name: "x", createdAt: 1 })));
    const r = await run("compare_mood_workout_days");
    expect(r).toMatchObject({ enough_data: true, average_mood_on_workout_days: 5, average_mood_on_other_days: 2, workout_days_counted: 4 });
    expect(r.note).toContain("not proof of cause");
  });
});
