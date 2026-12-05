import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type PersonalOSDB, type Workout, type WorkoutSet } from "@/core/db";
import {
  addSet,
  canonicalExercise,
  deleteSet,
  deleteWorkout,
  exerciseNames,
  lastSession,
  listWorkouts,
  restoreSet,
  restoreWorkout,
  setsOfWorkout,
  startWorkout,
  validateSet,
} from "./repo";
import {
  bestSet,
  formatClock,
  formatSet,
  formatVolume,
  groupSetsByExercise,
  isNewRecord,
  progressFor,
  summarize,
  volumeGrams,
} from "./stats";

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});

const set = (over: Partial<WorkoutSet> = {}): WorkoutSet => ({
  id: "s", workoutId: "w1", exercise: "Bench press", reps: 8, weightGrams: 60000, createdAt: 1, ...over,
});
const workout = (id: string, date: string, createdAt = 1): Workout => ({ id, date, name: "", createdAt });

describe("exercise names", () => {
  it("keeps one spelling, so history is not split by capital letters", () => {
    expect(canonicalExercise("bench   PRESS ", ["Bench press", "Squat"])).toBe("Bench press");
    expect(canonicalExercise("Deadlift", ["Bench press"])).toBe("Deadlift");
  });
});

describe("validateSet", () => {
  const input = { workoutId: "w", exercise: "Squat", reps: 5, weightGrams: 100000 };
  it("accepts bodyweight (0 kg)", () => {
    expect(validateSet({ ...input, weightGrams: 0 }).weightGrams).toBe(0);
  });
  it.each([
    ["no name", { exercise: "  " }, /exercise/],
    ["zero reps", { reps: 0 }, /reps/],
    ["fractional reps", { reps: 2.5 }, /reps/],
    ["negative weight", { weightGrams: -5 }, /weight/],
    ["a huge rep count", { reps: 5000 }, /reps/],
  ])("rejects %s", (_n, over, message) => {
    expect(() => validateSet({ ...input, ...over })).toThrow(message);
  });
});

describe("logging a workout", () => {
  it("starts a workout, adds sets in order and reads them back", async () => {
    const w = await startWorkout("Push", "2026-12-03", db);
    await addSet({ workoutId: w.id, exercise: "Bench press", reps: 8, weightGrams: 60000 }, db);
    await addSet({ workoutId: w.id, exercise: "bench press", reps: 6, weightGrams: 62500 }, db);
    const sets = await setsOfWorkout(w.id, db);
    expect(sets.map((s) => [s.exercise, s.reps, s.weightGrams])).toEqual([
      ["Bench press", 8, 60000],
      ["Bench press", 6, 62500], // the second one reused the first spelling
    ]);
    expect(await exerciseNames(db)).toEqual(["Bench press"]);
  });

  it("won't add a set to a workout that does not exist", async () => {
    await expect(
      addSet({ workoutId: "ghost", exercise: "Squat", reps: 5, weightGrams: 100000 }, db),
    ).rejects.toThrow(/no longer exists/);
  });

  it("deletes and restores a single set (Undo)", async () => {
    const w = await startWorkout("", "2026-12-03", db);
    const s = await addSet({ workoutId: w.id, exercise: "Squat", reps: 5, weightGrams: 100000 }, db);
    const gone = await deleteSet(s.id, db);
    expect(await setsOfWorkout(w.id, db)).toHaveLength(0);
    await restoreSet(gone!, db);
    expect(await db.sets.get(s.id)).toEqual(s);
  });

  it("deletes a workout with its sets and restores both (Undo)", async () => {
    const w = await startWorkout("Legs", "2026-12-03", db);
    await addSet({ workoutId: w.id, exercise: "Squat", reps: 5, weightGrams: 100000 }, db);
    await addSet({ workoutId: w.id, exercise: "Lunge", reps: 10, weightGrams: 20000 }, db);
    const snapshot = await deleteWorkout(w.id, db);
    expect(await db.workouts.count()).toBe(0);
    expect(await db.sets.count()).toBe(0); // no orphaned sets left behind
    await restoreWorkout(snapshot!, db);
    expect(await db.workouts.count()).toBe(1);
    expect(await db.sets.count()).toBe(2);
  });

  it("lists workouts newest first", async () => {
    await startWorkout("a", "2026-12-01", db);
    await startWorkout("c", "2026-12-03", db);
    await startWorkout("b", "2026-12-02", db);
    expect((await listWorkouts(db)).map((w) => w.name)).toEqual(["c", "b", "a"]);
  });
});

describe("last time", () => {
  it("finds the most recent OTHER workout with that exercise", async () => {
    const old = await startWorkout("old", "2026-11-20", db);
    const recent = await startWorkout("recent", "2026-11-27", db);
    const today = await startWorkout("today", "2026-12-03", db);
    await addSet({ workoutId: old.id, exercise: "Bench press", reps: 8, weightGrams: 55000 }, db);
    await addSet({ workoutId: recent.id, exercise: "Bench press", reps: 8, weightGrams: 60000 }, db);
    await new Promise((resolve) => setTimeout(resolve, 2)); // sets are ordered by creation time: don't let two tie
    await addSet({ workoutId: recent.id, exercise: "Bench press", reps: 7, weightGrams: 60000 }, db);
    await addSet({ workoutId: today.id, exercise: "Bench press", reps: 8, weightGrams: 62500 }, db);

    const last = await lastSession("bench PRESS", today.id, db);
    expect(last?.workout.name).toBe("recent");
    expect(last?.sets.map((s) => s.reps)).toEqual([8, 7]);
  });

  it("is null for an exercise you have not done before", async () => {
    const w = await startWorkout("", "2026-12-03", db);
    expect(await lastSession("Squat", w.id, db)).toBeNull();
    expect(await lastSession("   ", w.id, db)).toBeNull();
  });
});

describe("stats", () => {
  const sets = [
    set({ id: "1", exercise: "Squat", reps: 5, weightGrams: 100000, createdAt: 1 }),
    set({ id: "2", exercise: "Bench press", reps: 8, weightGrams: 60000, createdAt: 2 }),
    set({ id: "3", exercise: "squat", reps: 5, weightGrams: 102500, createdAt: 3 }),
  ];

  it("groups by exercise in the order first done, case-insensitively", () => {
    const groups = groupSetsByExercise(sets);
    expect(groups.map((g) => [g.exercise, g.sets.length])).toEqual([["Squat", 2], ["Bench press", 1]]);
  });

  it("totals volume in exact grams", () => {
    expect(volumeGrams(sets)).toBe(100000 * 5 + 60000 * 8 + 102500 * 5);
    expect(formatVolume(volumeGrams(sets))).toBe("1,493 kg"); // 1,492.5 rounds half up
    expect(summarize(sets)).toEqual({ exercises: 2, sets: 3, volumeGrams: 1492500 });
  });

  it("formats sets", () => {
    expect(formatSet({ weightGrams: 62500, reps: 6 })).toBe("62.5 kg × 6");
    expect(formatSet({ weightGrams: 0, reps: 12 })).toBe("12 reps");
  });

  it("picks the best set by estimated one-rep max, not by raw weight", () => {
    // 80 kg x 1 (est. 80) loses to 70 kg x 8 (est. 88.7).
    const light = set({ id: "a", weightGrams: 70000, reps: 8 });
    const heavy = set({ id: "b", weightGrams: 80000, reps: 1 });
    expect(bestSet([heavy, light])?.id).toBe("a");
    expect(bestSet([set({ weightGrams: 0, reps: 20 })])).toBeNull(); // bodyweight is no record
    expect(bestSet([])).toBeNull();
  });

  it("builds a progress line: best estimate per workout, oldest first", () => {
    const workouts = [workout("w1", "2026-11-20"), workout("w2", "2026-12-03")];
    const all = [
      set({ id: "1", workoutId: "w1", reps: 8, weightGrams: 55000 }),
      set({ id: "2", workoutId: "w1", reps: 5, weightGrams: 60000 }),
      set({ id: "3", workoutId: "w2", reps: 8, weightGrams: 62500 }),
      set({ id: "4", workoutId: "w2", exercise: "Squat", reps: 5, weightGrams: 100000 }),
    ];
    const points = progressFor("bench press", workouts, all);
    expect(points.map((p) => p.date)).toEqual(["2026-11-20", "2026-12-03"]);
    expect(points[1].oneRepMaxGrams).toBeGreaterThan(points[0].oneRepMaxGrams);
    expect(isNewRecord(points)).toBe(true);
    expect(isNewRecord(points.slice(0, 1))).toBe(false); // nothing to beat yet
    expect(isNewRecord([...points].reverse().map((p, i) => ({ ...p, date: points[i].date })))).toBe(false);
  });

  it("orders two workouts on the same day by when they were started", () => {
    // Morning and evening sessions share a date; listWorkouts returns newest first,
    // so a date-only sort would leave the evening session (the latest) in front.
    const morning = { ...workout("m", "2026-12-03", 100) };
    const evening = { ...workout("e", "2026-12-03", 200) };
    const all = [
      set({ id: "1", workoutId: "m", reps: 8, weightGrams: 60000 }),
      set({ id: "2", workoutId: "e", reps: 8, weightGrams: 65000 }),
    ];
    const points = progressFor("Bench press", [evening, morning], all); // newest first, as listed
    expect(points.map((p) => p.workoutId)).toEqual(["m", "e"]);
    expect(isNewRecord(points)).toBe(true);
  });

  it("formats the rest timer", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(600)).toBe("10:00");
    expect(formatClock(-3)).toBe("0:00");
  });
});
