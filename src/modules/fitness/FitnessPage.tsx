import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PlusIcon } from "@/app/icons";
import { addDays, formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { useToday } from "@/core/useToday";
import { formatEstimateKg } from "@/core/weight";
import { PlanSection } from "./PlanSection";
import { ProgressChart } from "./ProgressChart";
import { exerciseNames, listWorkouts } from "./repo";
import { StartSheet } from "./StartSheet";
import { bestSet, formatSet, formatVolume, isNewRecord, progressFor, summarize } from "./stats";

export function FitnessPage() {
  const [params, setParams] = useSearchParams();
  const [starting, setStarting] = useState(params.get("new") === "1");

  useEffect(() => {
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const workouts = useLiveQuery(() => listWorkouts(), []);
  const allSets = useLiveQuery(() => db.sets.toArray(), []);
  const names = useLiveQuery(() => exerciseNames(), []);
  const [chosen, setChosen] = useState<string | null>(null);
  const today = useToday();
  const thisWeek = workouts ? workouts.filter((w) => w.date >= addDays(today, -6)).length : 0;

  const exercise = chosen ?? names?.[0] ?? null;
  const points = exercise && workouts && allSets ? progressFor(exercise, workouts, allSets) : [];
  const best = exercise && allSets ? bestSet(allSets.filter((s) => s.exercise.toLowerCase() === exercise.toLowerCase())) : null;
  const recentNames = [...new Set((workouts ?? []).map((w) => w.name).filter(Boolean))].slice(0, 5);

  return (
    <>
      <h1 className="scoreboard text-5xl">Fitness</h1>
      {workouts && workouts.length > 0 && (
        <p className="num mt-2 text-lg text-ink-soft">
          {thisWeek} {thisWeek === 1 ? "workout" : "workouts"} in the last 7 days
        </p>
      )}

      <PlanSection />

      <button
        type="button"
        onClick={() => setStarting(true)}
        className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-lg border border-control text-lg font-semibold hover:bg-canvas"
      >
        <PlusIcon />
        Start workout
      </button>
      <p className="mt-2 text-base text-ink-soft">For a workout that isn&rsquo;t in your plan.</p>

      {names && names.length > 0 && exercise && (
        <section aria-label="Progress" className="mt-8 rounded-xl border border-rule bg-surface p-5">
          <h2 className="scoreboard text-3xl">Progress</h2>
          <label htmlFor="exercise" className="mt-3 block text-base font-medium">
            Exercise
          </label>
          <select
            id="exercise"
            value={exercise}
            onChange={(e) => setChosen(e.target.value)}
            className="mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-3 text-lg"
          >
            {names.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          {best && (
            <p className="mt-4 text-base">
              Best set: <strong className="num">{formatSet(best)}</strong>
              {isNewRecord(points) && (
                <span className="ml-2 rounded-full bg-accent px-3 py-1 text-sm font-semibold text-surface">
                  New record
                </span>
              )}
            </p>
          )}
          <div className="mt-3 text-ink">
            <ProgressChart exercise={exercise} points={points} />
          </div>
          {points.length > 0 && (
            <p className="mt-2 text-sm text-ink-soft">
              Estimated one-rep max is a way to compare sets with different weights and reps
              (weight &times; (1 + reps &divide; 30)). The latest is {formatEstimateKg(points[points.length - 1].oneRepMaxGrams)} kg.
            </p>
          )}
        </section>
      )}

      <section aria-label="History" className="mt-8">
        <h2 className="scoreboard text-3xl">History</h2>
        {workouts && workouts.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-control px-5 py-10 text-center">
            <p className="scoreboard text-2xl">No workouts yet</p>
            <p className="mt-1 text-base text-ink-soft">Start one, add your sets, and it shows up here.</p>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {(workouts ?? []).map((w) => {
              const summary = summarize((allSets ?? []).filter((s) => s.workoutId === w.id));
              return (
                <li key={w.id}>
                  <Link
                    to={`/fitness/workout/${w.id}`}
                    className="block rounded-xl border border-rule bg-surface p-4 hover:bg-canvas"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="scoreboard text-2xl">{w.name || "Workout"}</p>
                      <p className="text-base text-ink-soft">{formatDay(w.date)}</p>
                    </div>
                    <p className="num mt-1 text-base text-ink-soft">
                      {summary.sets === 0
                        ? "No sets yet"
                        : `${summary.exercises} ${summary.exercises === 1 ? "exercise" : "exercises"} · ${summary.sets} sets · ${formatVolume(summary.volumeGrams)}`}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {starting && <StartSheet recentNames={recentNames} onClose={() => setStarting(false)} />}
    </>
  );
}
