import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { PlusIcon } from "@/app/icons";
import { useToast } from "@/app/Toast";
import { formatDay } from "@/core/dates";
import type { PlanDay } from "@/core/db";
import { useToday } from "@/core/useToday";
import { listPlanDays, DAYS_MAX, resetPlan, restorePlan, seedPlanIfNeeded, startPlanWorkout, weekProgress } from "./plan";
import { PlanDaySheet } from "./PlanDaySheet";
import { listWorkouts } from "./repo";

/** The weekly plan: this week's progress, then each training day with its exercises. */
export function PlanSection() {
  const navigate = useNavigate();
  const toast = useToast();
  const today = useToday();
  const [sheet, setSheet] = useState<{ kind: "add" } | { kind: "edit"; day: PlanDay } | null>(null);

  useEffect(() => {
    void seedPlanIfNeeded(); // the starter plan, the first time Fitness is opened
  }, []);

  const days = useLiveQuery(() => listPlanDays(), []);
  const workouts = useLiveQuery(() => listWorkouts(), []);
  if (!days || !workouts) return null;
  const progress = weekProgress(days, workouts, today);

  async function start(day: PlanDay) {
    const workout = await startPlanWorkout(day.id, today);
    navigate(`/fitness/workout/${workout.id}`);
  }

  async function reset() {
    const before = await resetPlan();
    toast({ message: "Plan reset to the starter plan", actionLabel: "Undo", onAction: () => restorePlan(before) });
  }

  return (
    <section aria-label="Plan" className="mt-6">
      <h2 className="scoreboard text-3xl">This week&rsquo;s plan</h2>
      {days.length > 0 ? (
        <>
          <p className="num mt-1 text-lg">
            {progress.count} of {progress.total} workouts done
          </p>
          <ol className="mt-2 flex gap-1.5" aria-hidden="true">
            {days.map((d) => (
              <li key={d.id} className={`h-2 flex-1 rounded-full ${progress.done.has(d.id) ? "bg-primary" : "bg-rule"}`} />
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-1 text-base text-ink-soft">No training days yet. Add one, or start from the starter plan.</p>
      )}

      <ul className="mt-4 space-y-3" aria-label="Training days">
        {days.map((day) => {
          const doneOn = progress.done.get(day.id);
          const isNext = progress.next?.id === day.id;
          return (
            <li key={day.id} className={`rounded-xl border bg-surface p-4 ${isNext ? "border-ink" : "border-rule"}`}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="scoreboard text-2xl">{day.name}</h3>
                {doneOn ? (
                  <span className="text-base font-semibold">&#10003; Done {formatDay(doneOn, today)}</span>
                ) : (
                  isNext && <span className="text-base font-semibold">Next up</span>
                )}
              </div>
              <ul className="mt-2 space-y-1">
                {day.exercises.map((e) => (
                  <li key={e.name} className="flex justify-between gap-3 text-base">
                    <span className="min-w-0 truncate">{e.name}</span>
                    <span className="num shrink-0 text-ink-soft">
                      {e.sets}&times;{e.reps}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  aria-label={`Start ${day.name}`}
                  onClick={() => void start(day)}
                  className={`h-12 flex-1 rounded-lg text-base font-semibold ${
                    isNext ? "bg-primary text-on-primary hover:bg-primary-hover" : "border border-control hover:bg-canvas"
                  }`}
                >
                  {doneOn ? "Do it again" : "Start"}
                </button>
                <button
                  type="button"
                  aria-label={`Edit ${day.name}`}
                  onClick={() => setSheet({ kind: "edit", day })}
                  className="h-12 rounded-lg border border-control px-5 text-base font-semibold hover:bg-canvas"
                >
                  Edit
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap gap-2">
        {days.length < DAYS_MAX && (
          <button type="button" onClick={() => setSheet({ kind: "add" })} className="inline-flex h-12 items-center gap-2 rounded-lg border border-control px-4 text-base font-semibold hover:bg-canvas">
            <PlusIcon />
            Add a training day
          </button>
        )}
        <button type="button" onClick={() => void reset()} className="h-12 rounded-lg px-3 text-base text-ink-soft underline underline-offset-4">
          Reset to the starter plan
        </button>
      </div>

      {sheet?.kind === "add" && <PlanDaySheet onClose={() => setSheet(null)} />}
      {sheet?.kind === "edit" && <PlanDaySheet key={sheet.day.id} day={sheet.day} onClose={() => setSheet(null)} />}
    </section>
  );
}
