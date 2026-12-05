import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useToast } from "@/app/Toast";
import type { Task } from "@/core/db";
import { useToday } from "@/core/useToday";
import { addTask, clearDone, dueLabel, groupTasks, listTasks, restoreMany, setDone } from "./repo";
import { TaskSheet } from "./TaskSheet";

export function TasksPage() {
  const [params, setParams] = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // "New task" from the Home screen lands the cursor in the add field.
    if (params.get("new") === "1") input.current?.focus();
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const tasks = useLiveQuery(() => listTasks(), []);
  const today = useToday();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Task | null>(null);

  const groups = tasks ? groupTasks(tasks, today) : null;
  const empty = tasks !== undefined && tasks.length === 0;

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await addTask({ title, dueDate: null, priority: "normal" });
      setTitle("");
      input.current?.focus();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function wipeDone() {
    const cleared = await clearDone();
    if (cleared.length > 0) {
      toast({
        message: `Cleared ${cleared.length} finished ${cleared.length === 1 ? "task" : "tasks"}`,
        actionLabel: "Undo",
        onAction: () => restoreMany(cleared),
      });
    }
  }

  const sections: { title: string; items: Task[]; late?: boolean }[] = groups
    ? [
        { title: "Overdue", items: groups.overdue, late: true },
        { title: "Today", items: groups.today },
        { title: "Upcoming", items: groups.upcoming },
        { title: "Someday", items: groups.someday },
      ]
    : [];

  return (
    <>
      <h1 className="scoreboard text-5xl">Tasks</h1>

      <form onSubmit={add} className="mt-5 flex gap-2" noValidate>
        <div className="min-w-0 flex-1">
          <label htmlFor="new-task" className="sr-only">
            New task
          </label>
          <input
            id="new-task"
            ref={input}
            autoComplete="off"
            placeholder="Add a task"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-describedby={error ? "new-task-error" : undefined}
            aria-invalid={error ? true : undefined}
            className="block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
          />
        </div>
        <button type="submit" className="h-14 shrink-0 rounded-lg bg-primary px-5 text-lg font-semibold text-on-primary hover:bg-primary-hover">
          Add task
        </button>
      </form>
      {error && (
        <p id="new-task-error" role="alert" className="mt-2 text-base text-accent">
          {error}
        </p>
      )}

      {empty && (
        <div className="mt-6 rounded-xl border border-dashed border-control px-5 py-10 text-center">
          <p className="scoreboard text-2xl">Nothing to do</p>
          <p className="mt-1 text-base text-ink-soft">Add a task above. Tap it later to set a date or a reminder.</p>
        </div>
      )}

      <div className="mt-6 space-y-6">
        {sections.map(
          ({ title: heading, items, late }) =>
            items.length > 0 && (
              <section key={heading} aria-label={heading}>
                <h2 className="scoreboard text-3xl">{heading}</h2>
                <ul className="mt-3 space-y-3">
                  {items.map((task) => (
                    <TaskRow key={task.id} task={task} today={today} late={late} onOpen={() => setEditing(task)} />
                  ))}
                </ul>
              </section>
            ),
        )}

        {groups && groups.done.length > 0 && (
          <details className="rounded-xl border border-rule bg-surface px-4">
            <summary className="flex min-h-14 cursor-pointer items-center text-base font-medium">Done ({groups.done.length})</summary>
            <ul className="pb-2">
              {groups.done.slice(0, 30).map((task) => (
                <li key={task.id} className="flex min-h-12 items-center justify-between gap-3 text-ink-soft">
                  <span className="truncate line-through">{task.title}</span>
                  <button type="button" onClick={() => void setDone(task.id, false)} className="h-12 shrink-0 rounded-lg px-3 text-base underline underline-offset-4">
                    Reopen
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => void wipeDone()} className="mb-3 h-12 rounded-lg border border-control px-4 text-base font-semibold hover:bg-canvas">
              Clear finished tasks
            </button>
          </details>
        )}
      </div>

      {editing && <TaskSheet key={editing.id} task={editing} today={today} onClose={() => setEditing(null)} />}
    </>
  );
}

function TaskRow({ task, today, late, onOpen }: { task: Task; today: string; late?: boolean; onOpen: () => void }) {
  const toast = useToast();
  async function complete() {
    await setDone(task.id, true);
    toast({ message: `Done: ${task.title}`, actionLabel: "Undo", onAction: () => setDone(task.id, false) });
  }
  return (
    <li className={`flex items-center gap-2 rounded-xl border bg-surface p-3 ${late ? "border-accent" : "border-rule"}`}>
      <button
        type="button"
        aria-label={`Mark "${task.title}" as done`}
        onClick={() => void complete()}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-control hover:bg-canvas"
      />
      <button type="button" data-press="none" onClick={onOpen} className="min-w-0 flex-1 rounded-lg py-1 text-left hover:bg-canvas">
        <span className="block truncate text-lg font-medium">
          {task.priority === "high" && <span className="text-accent">High &middot; </span>}
          {task.title}
        </span>
        {task.dueDate && (
          <span className={`num block text-base ${late ? "font-semibold text-accent" : "text-ink-soft"}`}>{dueLabel(task.dueDate, today)}</span>
        )}
      </button>
    </li>
  );
}
