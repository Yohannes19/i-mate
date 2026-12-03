import { useLiveQuery } from "dexie-react-hooks";
import { addDays, formatDay, todayISO } from "@/core/dates";
import { db } from "@/core/db";
import { listWorkouts } from "./repo";
import { formatVolume, summarize } from "./stats";

export function FitnessSummary() {
  const data = useLiveQuery(async () => {
    const workouts = await listWorkouts();
    const sets = await db.sets.toArray();
    return { workouts, sets };
  }, []);

  const latest = data?.workouts[0];
  const weekStart = addDays(todayISO(), -6);
  const thisWeek = data ? data.workouts.filter((w) => w.date >= weekStart).length : 0;
  const summary = latest && data ? summarize(data.sets.filter((s) => s.workoutId === latest.id)) : null;

  if (data && !latest) return <p className="mt-1 text-base text-ink-soft">No workouts yet</p>;
  if (!latest) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;
  return (
    <>
      <p className="scoreboard mt-1 text-2xl">
        {thisWeek} {thisWeek === 1 ? "workout" : "workouts"} <span className="text-ink-soft">this week</span>
      </p>
      <p className="num mt-1 truncate text-base text-ink-soft">
        Last: {latest.name || "Workout"}, {formatDay(latest.date)}
        {summary && summary.sets > 0 ? ` · ${formatVolume(summary.volumeGrams)}` : ""}
      </p>
    </>
  );
}
