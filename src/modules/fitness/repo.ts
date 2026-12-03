import { isISODate, type ISODate } from "@/core/dates";
import { db as defaultDb, newId, type PersonalOSDB, type Workout, type WorkoutSet } from "@/core/db";

export const EXERCISE_MAX = 60;
export const NAME_MAX = 40;

/** Trim and collapse spaces. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

/** If you already log "Bench Press", typing "bench press" must not create a second
 * exercise with its own history. Returns the existing spelling when there is one. */
export function canonicalExercise(typed: string, known: readonly string[]): string {
  const clean = cleanName(typed);
  return known.find((k) => k.toLowerCase() === clean.toLowerCase()) ?? clean;
}

export interface SetInput {
  workoutId: string;
  exercise: string;
  reps: number;
  weightGrams: number;
}

export function validateSet(input: SetInput): SetInput {
  const exercise = cleanName(input.exercise);
  if (!exercise) throw new Error("Enter the exercise name.");
  if (exercise.length > EXERCISE_MAX) throw new Error(`Keep the exercise name under ${EXERCISE_MAX} characters.`);
  if (!Number.isSafeInteger(input.reps) || input.reps < 1 || input.reps > 1000) {
    throw new Error("Enter the number of reps (1 or more).");
  }
  if (!Number.isSafeInteger(input.weightGrams) || input.weightGrams < 0) {
    throw new Error("Enter the weight in kg (0 for bodyweight).");
  }
  return { ...input, exercise };
}

export async function startWorkout(
  name: string,
  date: ISODate,
  db: PersonalOSDB = defaultDb,
): Promise<Workout> {
  if (!isISODate(date)) throw new Error("Choose a valid date.");
  const clean = cleanName(name);
  if (clean.length > NAME_MAX) throw new Error(`Keep the workout name under ${NAME_MAX} characters.`);
  const workout: Workout = { id: newId(), date, name: clean, createdAt: Date.now() };
  await db.workouts.add(workout);
  return workout;
}

export interface WorkoutSnapshot {
  workout: Workout;
  sets: WorkoutSet[];
}

/** Deletes the workout and its sets together; returns both so Undo restores both. */
export async function deleteWorkout(
  id: string,
  db: PersonalOSDB = defaultDb,
): Promise<WorkoutSnapshot | undefined> {
  return db.transaction("rw", db.workouts, db.sets, async () => {
    const workout = await db.workouts.get(id);
    if (!workout) return undefined;
    const sets = await db.sets.where("workoutId").equals(id).toArray();
    await db.sets.bulkDelete(sets.map((s) => s.id));
    await db.workouts.delete(id);
    return { workout, sets };
  });
}

export async function restoreWorkout(snapshot: WorkoutSnapshot, db: PersonalOSDB = defaultDb): Promise<void> {
  await db.transaction("rw", db.workouts, db.sets, async () => {
    await db.workouts.put(snapshot.workout);
    await db.sets.bulkPut(snapshot.sets);
  });
}

export async function addSet(input: SetInput, db: PersonalOSDB = defaultDb): Promise<WorkoutSet> {
  const clean = validateSet(input);
  if (!(await db.workouts.get(clean.workoutId))) throw new Error("That workout no longer exists.");
  // Reuse the spelling you used before, so history stays in one place.
  const known = await exerciseNames(db);
  const set: WorkoutSet = {
    id: newId(),
    createdAt: Date.now(),
    ...clean,
    exercise: canonicalExercise(clean.exercise, known),
  };
  await db.sets.add(set);
  return set;
}

export async function deleteSet(id: string, db: PersonalOSDB = defaultDb): Promise<WorkoutSet | undefined> {
  const existing = await db.sets.get(id);
  if (existing) await db.sets.delete(id);
  return existing;
}

export async function restoreSet(set: WorkoutSet, db: PersonalOSDB = defaultDb): Promise<void> {
  await db.sets.put(set);
}

/** Newest first. */
export async function listWorkouts(db: PersonalOSDB = defaultDb): Promise<Workout[]> {
  const rows = await db.workouts.toArray();
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

export async function setsOfWorkout(workoutId: string, db: PersonalOSDB = defaultDb): Promise<WorkoutSet[]> {
  const rows = await db.sets.where("workoutId").equals(workoutId).toArray();
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

/** Every exercise you have logged, most-used first, for the name suggestions. */
export async function exerciseNames(db: PersonalOSDB = defaultDb): Promise<string[]> {
  const counts = new Map<string, number>();
  await db.sets.each((s) => counts.set(s.exercise, (counts.get(s.exercise) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

export interface PastSession {
  workout: Workout;
  sets: WorkoutSet[];
}

/** The most recent OTHER workout that included this exercise: "last time you did...". */
export async function lastSession(
  exercise: string,
  excludeWorkoutId: string,
  db: PersonalOSDB = defaultDb,
): Promise<PastSession | null> {
  const wanted = cleanName(exercise).toLowerCase();
  if (!wanted) return null;
  const sets = (await db.sets.toArray()).filter(
    (s) => s.workoutId !== excludeWorkoutId && s.exercise.toLowerCase() === wanted,
  );
  if (sets.length === 0) return null;
  const workouts = await db.workouts.bulkGet([...new Set(sets.map((s) => s.workoutId))]);
  const newest = workouts
    .filter((w): w is Workout => w !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)[0];
  if (!newest) return null;
  return {
    workout: newest,
    sets: sets.filter((s) => s.workoutId === newest.id).sort((a, b) => a.createdAt - b.createdAt),
  };
}
