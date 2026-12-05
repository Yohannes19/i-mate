import { useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import { addDays, type ISODate } from "@/core/dates";
import type { Task, TaskPriority } from "@/core/db";
import { ReminderSheet } from "@/modules/reminders/ReminderSheet";
import { deviceTimeZone, quickTimes } from "@/modules/reminders/times";
import { deleteTask, restoreTask, TITLE_MAX, updateTask } from "./repo";

const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

export function TaskSheet({ task, today, onClose }: { task: Task; today: ISODate; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState<string>(task.dueDate ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [error, setError] = useState<string | null>(null);
  const [remindAt, setRemindAt] = useState<number | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await updateTask(task.id, { title, dueDate: due === "" ? null : due, priority });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    const removed = await deleteTask(task.id);
    onClose();
    if (removed) toast({ message: `Deleted "${removed.title}"`, actionLabel: "Undo", onAction: () => restoreTask(removed) });
  }

  const chip = "h-12 rounded-full border border-control px-4 text-base hover:bg-canvas";
  return (
    <Sheet title="Edit task" onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor="task-title" className="text-base font-medium">
            Task
          </label>
          <input
            id="task-title"
            autoFocus
            autoComplete="off"
            maxLength={TITLE_MAX}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={error && !title.trim() ? true : undefined}
            className={FIELD}
          />
        </div>

        <div>
          <label htmlFor="task-due" className="text-base font-medium">
            Due date <span className="font-normal text-ink-soft">(optional)</span>
          </label>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Quick dates">
            <button type="button" className={chip} onClick={() => setDue(today)}>
              Today
            </button>
            <button type="button" className={chip} onClick={() => setDue(addDays(today, 1))}>
              Tomorrow
            </button>
            <button type="button" className={chip} onClick={() => setDue("")}>
              No date
            </button>
          </div>
          <input id="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} className={FIELD} />
        </div>

        <fieldset>
          <legend className="text-base font-medium">Priority</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["normal", "high"] as const).map((p) => (
              <label
                key={p}
                className={`flex h-12 cursor-pointer items-center justify-center rounded-lg text-base font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 ${
                  priority === p ? "bg-primary text-on-primary" : "border border-control hover:bg-canvas"
                }`}
              >
                <input type="radio" name="priority" value={p} checked={priority === p} onChange={() => setPriority(p)} className="sr-only" />
                {priority === p && <span aria-hidden="true">&#10003;&nbsp;</span>}
                {p === "high" ? "High" : "Normal"}
              </label>
            ))}
          </div>
        </fieldset>

        <button
          type="button"
          onClick={() => setRemindAt(quickTimes(Date.now(), deviceTimeZone())[2].at)}
          className="inline-flex min-h-12 items-center text-base text-ink-soft underline underline-offset-4"
        >
          Remind me about this
        </button>

        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          <button type="button" onClick={() => void remove()} className="h-14 rounded-lg border border-accent px-5 text-base font-semibold text-accent">
            Delete
          </button>
          <button type="submit" className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
            Save changes
          </button>
        </div>
      </form>
      {remindAt !== null && (
        <ReminderSheet
          prefill={{ title: task.title, dueAt: remindAt, link: { module: "tasks", id: task.id } }}
          onClose={() => setRemindAt(null)}
        />
      )}
    </Sheet>
  );
}
