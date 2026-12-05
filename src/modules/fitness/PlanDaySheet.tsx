import { useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import type { PlanDay } from "@/core/db";
import { NAME_MAX } from "./repo";
import { addPlanDay, deletePlanDay, formatExercises, restorePlanDay, updatePlanDay } from "./plan";

/** Add a training day, or edit/delete one (pass `day`). The exercises are one box of text,
 * one per line ("Bench press 4x8"): quick to type on a phone and easy to paste. */
export function PlanDaySheet({ day, onClose }: { day?: PlanDay; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(day?.name ?? "");
  const [text, setText] = useState(day ? formatExercises(day.exercises) : "");
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (day) await updatePlanDay(day.id, name, text);
      else await addPlanDay(name, text);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    if (!day) return;
    const removed = await deletePlanDay(day.id);
    onClose();
    if (removed) toast({ message: `Deleted "${removed.name}"`, actionLabel: "Undo", onAction: () => restorePlanDay(removed) });
  }

  return (
    <Sheet title={day ? "Edit training day" : "New training day"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor="plan-name" className="text-base font-medium">
            Name
          </label>
          <input
            id="plan-name"
            autoFocus
            autoComplete="off"
            maxLength={NAME_MAX}
            placeholder="Upper A"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
          />
        </div>
        <div>
          <label htmlFor="plan-exercises" className="text-base font-medium">
            Exercises
          </label>
          <p id="plan-exercises-help" className="text-base text-ink-soft">
            One per line: the name, then sets and reps, like <span className="num">Bench press 4x8</span>.
          </p>
          <textarea
            id="plan-exercises"
            rows={9}
            aria-describedby="plan-exercises-help"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className="num mt-1.5 block w-full rounded-lg border border-control bg-surface px-4 py-3 text-lg leading-relaxed"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          {day && (
            <button type="button" onClick={() => void remove()} className="h-14 rounded-lg border border-accent px-5 text-base font-semibold text-accent">
              Delete
            </button>
          )}
          <button type="submit" className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
            {day ? "Save changes" : "Add day"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
