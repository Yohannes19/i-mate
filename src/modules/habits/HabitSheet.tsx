import { useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import type { Habit } from "@/core/db";
import { addHabit, deleteHabit, NAME_MAX, renameHabit, restoreHabit } from "./repo";

const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

/** Add a habit, or rename/delete one (pass `habit`). */
export function HabitSheet({ habit, onClose }: { habit?: Habit; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(habit?.name ?? "");
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (habit) await renameHabit(habit.id, name);
      else await addHabit(name);
      toast({ message: habit ? "Habit renamed" : `Now tracking "${name.trim()}"` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    if (!habit) return;
    const snapshot = await deleteHabit(habit.id);
    onClose();
    if (snapshot) {
      const days = snapshot.checks.length;
      toast({
        message: `Deleted "${snapshot.habit.name}" and its ${days} ${days === 1 ? "day" : "days"} of history`,
        actionLabel: "Undo",
        onAction: () => restoreHabit(snapshot),
      });
    }
  }

  return (
    <Sheet title={habit ? "Edit habit" : "New habit"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor="habit-name" className="text-base font-medium">
            Habit
          </label>
          <input
            id="habit-name"
            autoFocus
            autoComplete="off"
            maxLength={NAME_MAX}
            placeholder="Read 20 pages"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-describedby={error ? "habit-error" : undefined}
            aria-invalid={error ? true : undefined}
            className={FIELD}
          />
        </div>
        {error && (
          <p id="habit-error" role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          {habit && (
            <button type="button" onClick={() => void remove()} className="h-14 rounded-lg border border-accent px-5 text-base font-semibold text-accent">
              Delete
            </button>
          )}
          <button type="submit" className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
            {habit ? "Save changes" : "Add habit"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
