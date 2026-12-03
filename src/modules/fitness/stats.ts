import type { ISODate } from "@/core/dates";
import type { Workout, WorkoutSet } from "@/core/db";
import { estimateOneRepMaxGrams, formatKg } from "@/core/weight";

/** Pure functions over workouts and sets. */

export interface ExerciseGroup {
  exercise: string;
  sets: WorkoutSet[];
}

/** Sets grouped by exercise, in the order each exercise was first done, and the
 * sets in the order they were done. */
export function groupSetsByExercise(sets: readonly WorkoutSet[]): ExerciseGroup[] {
  const ordered = [...sets].sort((a, b) => a.createdAt - b.createdAt);
  const groups: ExerciseGroup[] = [];
  for (const set of ordered) {
    const group = groups.find((g) => g.exercise.toLowerCase() === set.exercise.toLowerCase());
    if (group) group.sets.push(set);
    else groups.push({ exercise: set.exercise, sets: [set] });
  }
  return groups;
}

/** Total weight lifted: sum of weight x reps, in whole grams (exact). */
export function volumeGrams(sets: readonly WorkoutSet[]): number {
  return sets.reduce((total, s) => total + s.weightGrams * s.reps, 0);
}

/** 4820000 g -> "4,820 kg". */
export function formatVolume(grams: number): string {
  return `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(Math.round(grams / 1000))} kg`;
}

/** "60 kg x 8", or "8 reps" for bodyweight. */
export function formatSet(set: Pick<WorkoutSet, "weightGrams" | "reps">): string {
  return set.weightGrams === 0 ? `${set.reps} reps` : `${formatKg(set.weightGrams)} kg × ${set.reps}`;
}

export interface WorkoutSummary {
  exercises: number;
  sets: number;
  volumeGrams: number;
}

export function summarize(sets: readonly WorkoutSet[]): WorkoutSummary {
  return {
    exercises: groupSetsByExercise(sets).length,
    sets: sets.length,
    volumeGrams: volumeGrams(sets),
  };
}

/** The best set of a group by estimated one-rep max. Lets sets with different reps
 * and weights be compared fairly. Bodyweight sets (0 kg) never count as a record. */
export function bestSet(sets: readonly WorkoutSet[]): WorkoutSet | null {
  let best: WorkoutSet | null = null;
  let bestValue = 0;
  for (const set of sets) {
    const value = estimateOneRepMaxGrams(set.weightGrams, set.reps);
    if (value > bestValue) {
      best = set;
      bestValue = value;
    }
  }
  return best;
}

export interface ProgressPoint {
  date: ISODate;
  workoutId: string;
  oneRepMaxGrams: number;
}

/** For one exercise: the best estimated one-rep max of each workout, oldest first.
 * This is the line on the progress chart. Two workouts on the same day are ordered
 * by when they were started, so "the latest" really is the latest. */
export function progressFor(
  exercise: string,
  workouts: readonly Workout[],
  sets: readonly WorkoutSet[],
): ProgressPoint[] {
  const wanted = exercise.toLowerCase();
  const points: (ProgressPoint & { startedAt: number })[] = [];
  for (const workout of workouts) {
    const mine = sets.filter((s) => s.workoutId === workout.id && s.exercise.toLowerCase() === wanted);
    const best = bestSet(mine);
    if (best) {
      points.push({
        date: workout.date,
        workoutId: workout.id,
        oneRepMaxGrams: estimateOneRepMaxGrams(best.weightGrams, best.reps),
        startedAt: workout.createdAt,
      });
    }
  }
  return points
    .sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt)
    .map(({ startedAt: _startedAt, ...point }) => point);
}

/** True when the newest point is the highest ever (and there is something to beat). */
export function isNewRecord(points: readonly ProgressPoint[]): boolean {
  if (points.length < 2) return false;
  const latest = points[points.length - 1].oneRepMaxGrams;
  return latest > Math.max(...points.slice(0, -1).map((p) => p.oneRepMaxGrams));
}

/** 65 -> "1:05", 600 -> "10:00". For the rest timer. */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
