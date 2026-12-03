import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router";
import { addDays, formatDay, todayISO } from "@/core/dates";
import { db } from "@/core/db";
import { listWorkouts } from "./repo";
import { formatVolume, summarize } from "./stats";

export function FitnessHomeCard() {
  const data = useLiveQuery(async () => {
    const workouts = await listWorkouts();
    const sets = await db.sets.toArray();
    return { workouts, sets };
  }, []);

  const latest = data?.workouts[0];
  const weekStart = addDays(todayISO(), -6);
  const thisWeek = data ? data.workouts.filter((w) => w.date >= weekStart).length : 0;
  const summary = latest && data ? summarize(data.sets.filter((s) => s.workoutId === latest.id)) : null;

  return (
    <Link to="/fitness" className="block rounded-xl border border-rule bg-surface p-5 hover:bg-canvas">
      <h2 className="scoreboard text-2xl">Training</h2>
      {data && !latest ? (
        <p className="mt-1 text-base text-ink-soft">No workouts yet. Tap to start your first.</p>
      ) : latest ? (
        <>
          <p className="scoreboard mt-1 text-3xl">
            {thisWeek} {thisWeek === 1 ? "workout" : "workouts"} <span className="text-ink-soft">this week</span>
          </p>
          <p className="num mt-1 text-base text-ink-soft">
            Last: {latest.name || "Workout"}, {formatDay(latest.date)}
            {summary && summary.sets > 0 ? ` · ${formatVolume(summary.volumeGrams)}` : ""}
          </p>
        </>
      ) : (
        <p className="mt-1 text-base text-ink-soft">&nbsp;</p>
      )}
    </Link>
  );
}
