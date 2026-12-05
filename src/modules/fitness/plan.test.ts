import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB, type PlanDay, type Workout } from "@/core/db";
import {
  addPlanDay, deletePlanDay, formatExercises, listPlanDays, parseExercises, plannedProgress, resetPlan, restorePlan,
  restorePlanDay, seedPlanIfNeeded, startPlanWorkout, STARTER_PLAN, updatePlanDay, validateDay, weekProgress, weekStart,
} from "./plan";

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

describe("reading the exercise list", () => {
  it("reads 'name setsxreps' on each line, tolerating spaces, capital X and the × sign", () => {
    expect(parseExercises("Bench press 4x8\n  Squat  3 x 10 \nRow 5×5\nCurl 3X12")).toEqual([
      { name: "Bench press", sets: 4, reps: 8 },
      { name: "Squat", sets: 3, reps: 10 },
      { name: "Row", sets: 5, reps: 5 },
      { name: "Curl", sets: 3, reps: 12 },
    ]);
  });
  it("skips blank lines, but keeps the real line number in errors", () => {
    expect(() => parseExercises("Bench 4x8\n\nSquat")).toThrow('Line 3: write it like "Bench press 4x8".');
  });
  it.each([
    ["nothing", "  \n ", /at least one/],
    ["no sets and reps", "Bench press", /Line 1/],
    ["a number first", "4x8 Bench", /Line 1/],
    ["too many sets", "Bench 11x8", /sets must be 1 to 10/],
    ["zero reps", "Bench 3x0", /reps 1 to 100/],
    ["too many reps", "Bench 3x101", /reps 1 to 100/],
    ["a repeated exercise", "Bench 3x8\nbench 4x6", /Line 2: "bench" is already/],
    ["a very long name", `${"x".repeat(61)} 3x8`, /under 60/],
  ])("rejects %s", (_n, text, message) => {
    expect(() => parseExercises(text)).toThrow(message);
  });
  it("allows at most 20 exercises", () => {
    expect(() => parseExercises(Array.from({ length: 21 }, (_, i) => `Move ${i} 3x8`).join("\n"))).toThrow(/20 exercises/);
  });
  it("formats back to the same text it reads", () => {
    const list = parseExercises("Bench press 4x8\nSquat 3x10");
    expect(parseExercises(formatExercises(list))).toEqual(list);
  });
  it("a day needs a name", () => {
    expect(() => validateDay(" ", "Bench 3x8")).toThrow(/name/);
    expect(() => validateDay("x".repeat(41), "Bench 3x8")).toThrow(/under 40/);
    expect(validateDay("  Push  day ", "Bench 3x8").name).toBe("Push day");
  });
});

describe("the starter plan", () => {
  it("is four days, each readable by the same parser the editor uses", () => {
    expect(STARTER_PLAN).toHaveLength(4);
    for (const day of STARTER_PLAN) expect(parseExercises(formatExercises(day.exercises))).toEqual(day.exercises);
  });
  it("is put in once on first use, in order, with its own ids", async () => {
    expect(await seedPlanIfNeeded(db)).toBe(true);
    const days = await listPlanDays(db);
    expect(days.map((d) => d.name)).toEqual(["Upper A", "Lower A", "Upper B", "Lower B"]);
    expect(new Set(days.map((d) => d.id)).size).toBe(4);
    expect(await seedPlanIfNeeded(db)).toBe(false);
    expect(await db.planDays.count()).toBe(4);
  });
  it("is not brought back after the person deletes every day", async () => {
    await seedPlanIfNeeded(db);
    for (const d of await listPlanDays(db)) await deletePlanDay(d.id, db);
    expect(await seedPlanIfNeeded(db)).toBe(false);
    expect(await db.planDays.count()).toBe(0);
  });
  it("does not overwrite a plan that already exists (for example a restored backup)", async () => {
    await db.planDays.add({ id: "mine", name: "Mine", order: 0, exercises: [{ name: "Squat", sets: 5, reps: 5 }] });
    expect(await seedPlanIfNeeded(db)).toBe(false);
    expect((await listPlanDays(db)).map((d) => d.name)).toEqual(["Mine"]);
  });
  it("two at once still seed only once", async () => {
    await Promise.all([seedPlanIfNeeded(db), seedPlanIfNeeded(db)]);
    expect(await db.planDays.count()).toBe(4);
  });
});

describe("editing the plan", () => {
  it("adds, edits and deletes a day, and Undo restores it exactly", async () => {
    const day = await addPlanDay("Arms", "Curl 3x12\nDip 3x10", db);
    expect(day.order).toBe(0);
    const second = await addPlanDay("Legs", "Squat 4x8", db);
    expect(second.order).toBe(1);
    await updatePlanDay(day.id, "Arms and abs", "Curl 4x10", db);
    expect(await db.planDays.get(day.id)).toMatchObject({ name: "Arms and abs", exercises: [{ name: "Curl", sets: 4, reps: 10 }], order: 0 });
    const gone = await deletePlanDay(day.id, db);
    expect(await db.planDays.count()).toBe(1);
    await restorePlanDay(gone!, db);
    expect(await db.planDays.get(day.id)).toEqual(gone);
    await expect(updatePlanDay("nope", "x", "A 1x1", db)).rejects.toThrow(/no longer exists/);
  });
  it("a week has at most seven days", async () => {
    for (let i = 0; i < 7; i++) await addPlanDay(`Day ${i}`, "Squat 3x8", db);
    await expect(addPlanDay("Eighth", "Squat 3x8", db)).rejects.toThrow(/at most 7/);
  });
  it("reset replaces everything with the starter plan and returns the old one for Undo", async () => {
    await addPlanDay("Custom", "Squat 5x5", db);
    const before = await resetPlan(db);
    expect(before.map((d) => d.name)).toEqual(["Custom"]);
    expect((await listPlanDays(db)).map((d) => d.name)).toEqual(["Upper A", "Lower A", "Upper B", "Lower B"]);
    await restorePlan(before, db);
    expect((await listPlanDays(db)).map((d) => d.name)).toEqual(["Custom"]);
  });
});

describe("the week", () => {
  it("runs Monday to Sunday", () => {
    expect(weekStart("2026-12-07")).toBe("2026-12-07"); // a Monday
    expect(weekStart("2026-12-09")).toBe("2026-12-07"); // Wednesday
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday belongs to the week that started Monday
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekStart("2027-01-01")).toBe("2026-12-28"); // across the year end
  });

  const days: PlanDay[] = [0, 1, 2, 3].map((order) => ({ id: `d${order}`, name: `Day ${order}`, order, exercises: [{ name: "Squat", sets: 3, reps: 8 }] }));
  const w = (date: string, planDayId?: string | null, id = date + planDayId): Workout => ({ id, date, name: "x", createdAt: 1, planDayId });

  it("counts a plan day as done once a workout from it exists this week; next is the first not done", () => {
    const p = weekProgress(days, [w("2026-12-07", "d0"), w("2026-12-09", "d1")], "2026-12-10");
    expect(p.count).toBe(2);
    expect(p.total).toBe(4);
    expect(p.next?.id).toBe("d2");
    expect(p.done.get("d1")).toBe("2026-12-09");
  });
  it("ignores last week, free workouts, other plans and the same day twice", () => {
    const p = weekProgress(days, [w("2026-12-06", "d0"), w("2026-12-08", null), w("2026-12-08", undefined, "free"), w("2026-12-08", "gone"), w("2026-12-08", "d1", "a"), w("2026-12-09", "d1", "b")], "2026-12-10");
    expect([...p.done.keys()]).toEqual(["d1"]);
    expect(p.done.get("d1")).toBe("2026-12-08"); // the first time it was done this week
    expect(p.next?.id).toBe("d0");
  });
  it("a fresh week starts from zero", () => {
    expect(weekProgress(days, [w("2026-12-09", "d0")], "2026-12-14")).toMatchObject({ count: 0, total: 4 });
  });
  it("when everything is done there is no next day; with no plan there is nothing to do", () => {
    const dates = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"];
    const all = days.map((d, i) => w(dates[i], d.id));
    expect(weekProgress(days, all, "2026-12-10").next).toBeNull();
    expect(weekProgress([], all, "2026-12-10")).toMatchObject({ count: 0, total: 0, next: null });
  });
});

describe("working through a plan day", () => {
  it("starts a workout named after the day and linked to it", async () => {
    await seedPlanIfNeeded(db);
    const [first] = await listPlanDays(db);
    const workout = await startPlanWorkout(first.id, "2026-12-08", 5, db);
    expect(workout).toMatchObject({ name: "Upper A", planDayId: first.id, date: "2026-12-08" });
    expect(await db.workouts.get(workout.id)).toEqual(workout);
    await expect(startPlanWorkout("nope", "2026-12-08", 5, db)).rejects.toThrow(/no longer exists/);
  });
  it("tracks logged sets per planned exercise, ignoring case, and marks complete ones", () => {
    const day: PlanDay = { id: "d", name: "D", order: 0, exercises: [{ name: "Bench press", sets: 3, reps: 8 }, { name: "Squat", sets: 2, reps: 5 }] };
    const progress = plannedProgress(day, [{ exercise: "bench PRESS" }, { exercise: "Bench press" }, { exercise: "Bench press" }, { exercise: "Squat" }, { exercise: "Curl" }]);
    expect(progress.map((p) => [p.exercise.name, p.logged, p.complete])).toEqual([["Bench press", 3, true], ["Squat", 1, false]]);
  });
});
