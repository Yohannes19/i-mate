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
  // Days the person opened (or closed) by hand. Untouched, only the next day is open.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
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

  function toggle(id: string) {
    setToggled((t) => {
      const next = new Set(t);
      if (!next.delete(id)) next.add(id);
      return next;
    });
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
          // Only the next day shows its exercises; the rest stay one row so History is not buried.
          const open = isNext !== toggled.has(day.id);
          const listId = `day-${day.id}-exercises`;
          const count = `${day.exercises.length} ${day.exercises.length === 1 ? "exercise" : "exercises"}`;
          const status = doneOn ? `✓ Done ${formatDay(doneOn, today)}` : isNext ? "Next up" : null;
          return (
            <li key={day.id} className={`rounded-xl border bg-surface px-4 py-3 ${isNext ? "border-ink" : "border-rule"}`}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={listId}
                  aria-label={`${open ? "Hide" : "Show"} exercises for ${day.name}`}
                  onClick={() => toggle(day.id)}
                  className="-ml-2 flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left hover:bg-canvas"
                >
                  <span aria-hidden="true" className={`shrink-0 text-ink-soft transition-transform ${open ? "rotate-90" : ""}`}>
                    &#9656;
                  </span>
                  <span className="min-w-0">
                    <h3 className="scoreboard truncate text-2xl">{day.name}</h3>
                    <span className="block truncate text-sm text-ink-soft">{status ? `${status} · ${count}` : count}</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Start ${day.name}`}
                  onClick={() => void start(day)}
                  className={`h-12 shrink-0 rounded-lg px-4 text-base font-semibold ${
                    isNext ? "bg-primary text-on-primary hover:bg-primary-hover" : "border border-control hover:bg-canvas"
                  }`}
                >
                  {doneOn ? "Do it again" : "Start"}
                </button>
                <button
                  type="button"
                  aria-label={`Edit ${day.name}`}
                  onClick={() => setSheet({ kind: "edit", day })}
                  className="h-12 shrink-0 rounded-lg border border-control px-3 text-base font-semibold hover:bg-canvas"
                >
                  Edit
                </button>
              </div>
              {open && (
                <ul id={listId} className="mt-2 space-y-1 border-t border-rule pt-2">
                  {day.exercises.map((e) => (
                    <li key={e.name} className="flex justify-between gap-3 text-base">
                      <span className="min-w-0 truncate">{e.name}</span>
                      <span className="num shrink-0 text-ink-soft">
                        {e.sets}&times;{e.reps}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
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
