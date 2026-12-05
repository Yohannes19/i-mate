import { addDays, type ISODate } from "@/core/dates";
import { db as defaultDb, newId, type PersonalOSDB, type PlanDay, type PlanExercise, type Workout } from "@/core/db";
import { cleanName, EXERCISE_MAX, NAME_MAX } from "./repo";

/** The weekly training plan: a few named days, each a list of exercises with sets x reps.
 * Starting a day creates a workout linked to it; the week's progress is how many
 * plan days have such a workout since Monday. */

export const SETS_MAX = 10;
export const REPS_MAX = 100;
export const EXERCISES_MAX = 20;
export const DAYS_MAX = 7;
const SEEDED_KEY = "fitnessPlanSeeded";

/** A common four-day upper/lower split. Only a starting point: every day can be edited. */
export const STARTER_PLAN: readonly { name: string; exercises: readonly PlanExercise[] }[] = [
  {
    name: "Upper A",
    exercises: [
      { name: "Bench press", sets: 4, reps: 8 },
      { name: "Barbell row", sets: 4, reps: 8 },
      { name: "Overhead press", sets: 3, reps: 10 },
      { name: "Lat pulldown", sets: 3, reps: 10 },
      { name: "Biceps curl", sets: 3, reps: 12 },
      { name: "Triceps pushdown", sets: 3, reps: 12 },
    ],
  },
  {
    name: "Lower A",
    exercises: [
      { name: "Squat", sets: 4, reps: 8 },
      { name: "Romanian deadlift", sets: 3, reps: 10 },
      { name: "Leg press", sets: 3, reps: 12 },
      { name: "Leg curl", sets: 3, reps: 12 },
      { name: "Calf raise", sets: 4, reps: 15 },
    ],
  },
  {
    name: "Upper B",
    exercises: [
      { name: "Incline dumbbell press", sets: 4, reps: 10 },
      { name: "Pull-up", sets: 4, reps: 8 },
      { name: "Dumbbell shoulder press", sets: 3, reps: 10 },
      { name: "Cable row", sets: 3, reps: 12 },
      { name: "Lateral raise", sets: 3, reps: 15 },
      { name: "Face pull", sets: 3, reps: 15 },
    ],
  },
  {
    name: "Lower B",
    exercises: [
      { name: "Deadlift", sets: 3, reps: 5 },
      { name: "Walking lunge", sets: 3, reps: 12 },
      { name: "Hip thrust", sets: 3, reps: 10 },
      { name: "Leg extension", sets: 3, reps: 12 },
      { name: "Hanging leg raise", sets: 3, reps: 12 },
    ],
  },
];

/** Read the editing box: one exercise per line, like "Bench press 4x8". Says which line is wrong. */
export function parseExercises(text: string): PlanExercise[] {
  const out: PlanExercise[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    const n = index + 1;
    const m = /^(.*\S)\s+(\d{1,3})\s*[x×]\s*(\d{1,3})$/i.exec(line);
    if (!m) throw new Error(`Line ${n}: write it like "Bench press 4x8".`);
    const name = cleanName(m[1]);
    const sets = Number(m[2]);
    const reps = Number(m[3]);
    if (name.length > EXERCISE_MAX) throw new Error(`Line ${n}: keep the name under ${EXERCISE_MAX} characters.`);
    if (sets < 1 || sets > SETS_MAX || reps < 1 || reps > REPS_MAX) {
      throw new Error(`Line ${n}: sets must be 1 to ${SETS_MAX} and reps 1 to ${REPS_MAX}.`);
    }
    if (seen.has(name.toLowerCase())) throw new Error(`Line ${n}: "${name}" is already in this day.`);
    seen.add(name.toLowerCase());
    out.push({ name, sets, reps });
  });
  if (out.length === 0) throw new Error("Add at least one exercise.");
  if (out.length > EXERCISES_MAX) throw new Error(`Keep a day to ${EXERCISES_MAX} exercises or fewer.`);
  return out;
}

export const formatExercises = (list: readonly PlanExercise[]): string =>
  list.map((e) => `${e.name} ${e.sets}x${e.reps}`).join("\n");

export function validateDay(name: string, text: string): { name: string; exercises: PlanExercise[] } {
  const clean = cleanName(name);
  if (!clean) throw new Error("Give the day a name.");
  if (clean.length > NAME_MAX) throw new Error(`Keep the name under ${NAME_MAX} characters.`);
  return { name: clean, exercises: parseExercises(text) };
}

export async function listPlanDays(d: PersonalOSDB = defaultDb): Promise<PlanDay[]> {
  return (await d.planDays.toArray()).sort((a, b) => a.order - b.order);
}

const withIds = (): PlanDay[] =>
  STARTER_PLAN.map((day, order) => ({ id: newId(), name: day.name, order, exercises: day.exercises.map((e) => ({ ...e })) }));

/** The first time Fitness opens, put the starter plan in. Done once: deleting every day later
 * leaves it empty instead of bringing the starter back. Returns whether it added anything. */
export async function seedPlanIfNeeded(d: PersonalOSDB = defaultDb): Promise<boolean> {
  return d.transaction("rw", d.planDays, d.settings, async () => {
    if ((await d.settings.get(SEEDED_KEY))?.value === 1) return false;
    await d.settings.put({ key: SEEDED_KEY, value: 1 });
    if ((await d.planDays.count()) > 0) return false;
    await d.planDays.bulkAdd(withIds());
    return true;
  });
}

export async function addPlanDay(name: string, text: string, d: PersonalOSDB = defaultDb): Promise<PlanDay> {
  const clean = validateDay(name, text);
  const days = await listPlanDays(d);
  if (days.length >= DAYS_MAX) throw new Error(`A week has at most ${DAYS_MAX} days.`);
  const day: PlanDay = { id: newId(), ...clean, order: days.length === 0 ? 0 : days[days.length - 1].order + 1 };
  await d.planDays.add(day);
  return day;
}

export async function updatePlanDay(id: string, name: string, text: string, d: PersonalOSDB = defaultDb): Promise<void> {
  const clean = validateDay(name, text);
  if (!(await d.planDays.update(id, clean))) throw new Error("That day no longer exists.");
}

export async function deletePlanDay(id: string, d: PersonalOSDB = defaultDb): Promise<PlanDay | undefined> {
  const existing = await d.planDays.get(id);
  if (existing) await d.planDays.delete(id);
  return existing;
}

export async function restorePlanDay(day: PlanDay, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.planDays.put(day);
}

/** Replace the plan with the starter plan. Returns what was there, so it can be undone. */
export async function resetPlan(d: PersonalOSDB = defaultDb): Promise<PlanDay[]> {
  return d.transaction("rw", d.planDays, d.settings, async () => {
    const before = await listPlanDays(d);
    await d.planDays.clear();
    await d.planDays.bulkAdd(withIds());
    await d.settings.put({ key: SEEDED_KEY, value: 1 });
    return before;
  });
}

export async function restorePlan(days: readonly PlanDay[], d: PersonalOSDB = defaultDb): Promise<void> {
  await d.transaction("rw", d.planDays, async () => {
    await d.planDays.clear();
    await d.planDays.bulkAdd([...days]);
  });
}

/** The Monday of the week a date is in (weeks run Monday to Sunday). */
export function weekStart(date: ISODate): ISODate {
  const dow = new Date(`${date}T12:00:00`).getDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

export interface WeekProgress {
  /** Plan day id -> the date it was done this week. */
  done: Map<string, ISODate>;
  count: number;
  total: number;
  /** The first plan day, in order, that hasn't been done this week. */
  next: PlanDay | null;
}

/** A plan day counts as done this week once a workout started from it exists since Monday. */
export function weekProgress(days: readonly PlanDay[], workouts: readonly Workout[], today: ISODate): WeekProgress {
  const from = weekStart(today);
  const ids = new Set(days.map((d) => d.id));
  const done = new Map<string, ISODate>();
  for (const w of workouts) {
    if (!w.planDayId || !ids.has(w.planDayId) || w.date < from || w.date > today) continue;
    const seen = done.get(w.planDayId);
    if (seen === undefined || w.date < seen) done.set(w.planDayId, w.date);
  }
  const ordered = [...days].sort((a, b) => a.order - b.order);
  return { done, count: done.size, total: days.length, next: ordered.find((d) => !done.has(d.id)) ?? null };
}

/** Begin a workout from a plan day: named after it and linked to it. */
export async function startPlanWorkout(
  planDayId: string,
  date: ISODate,
  now = Date.now(),
  d: PersonalOSDB = defaultDb,
): Promise<Workout> {
  const day = await d.planDays.get(planDayId);
  if (!day) throw new Error("That day no longer exists.");
  const workout: Workout = { id: newId(), date, name: day.name, createdAt: now, planDayId: day.id };
  await d.workouts.add(workout);
  return workout;
}

export interface PlannedProgress {
  exercise: PlanExercise;
  logged: number;
  complete: boolean;
}

/** For a workout started from a plan day: how many sets of each planned exercise are logged. */
export function plannedProgress(day: PlanDay, sets: readonly { exercise: string }[]): PlannedProgress[] {
  return day.exercises.map((exercise) => {
    const logged = sets.filter((s) => s.exercise.toLowerCase() === exercise.name.toLowerCase()).length;
    return { exercise, logged, complete: logged >= exercise.sets };
  });
}
