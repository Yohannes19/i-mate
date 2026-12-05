import { useEffect, useId, useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import type { EntityRef, Reminder } from "@/core/db";
import type { Repeat } from "@/core/zoned";
import { resolveLink } from "@/modules/links";
import { addReminder, deleteReminder, restoreReminder, TITLE_MAX, updateReminder } from "./repo";
import {
  deviceTimeZone,
  formatWhen,
  instantToLocalInput,
  localInputToInstant,
  quickTimes,
  REPEAT_LABEL,
} from "./times";

const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

export interface ReminderPrefill {
  title: string;
  dueAt: number;
  repeat?: Repeat;
  link?: EntityRef | null;
}

/** Add a reminder, or edit/delete one (pass `reminder`). Other modules can open it
 * with a `prefill`, for example "remind me to train again", linked to a workout. */
export function ReminderSheet({
  reminder,
  prefill,
  onClose,
}: {
  reminder?: Reminder;
  prefill?: ReminderPrefill;
  onClose: () => void;
}) {
  const toast = useToast();
  const timeZone = reminder?.timezone ?? deviceTimeZone();
  const errorId = useId();
  const [opened] = useState(() => Date.now()); // the quick times are relative to when this opened
  const [title, setTitle] = useState(reminder?.title ?? prefill?.title ?? "");
  const [when, setWhen] = useState(() => {
    const start = reminder?.dueAt ?? prefill?.dueAt ?? quickTimes(opened, timeZone)[0].at;
    return instantToLocalInput(start, timeZone);
  });
  const [repeat, setRepeat] = useState<Repeat>(reminder?.repeat ?? prefill?.repeat ?? "none");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const link = reminder?.link ?? prefill?.link ?? null;
  const [linked, setLinked] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    if (link) void resolveLink(link).then((r) => current && setLinked(r?.label ?? null));
    return () => {
      current = false;
    };
  }, [link]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const dueAt = localInputToInstant(when, timeZone);
    if (dueAt === null) return setError("Choose a date and time.");
    setSaving(true);
    try {
      const input = { title, dueAt, repeat, timezone: timeZone, link };
      if (reminder) await updateReminder(reminder.id, input);
      else await addReminder(input);
      toast({ message: `Reminder set for ${formatWhen(dueAt, Date.now(), timeZone)}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!reminder) return;
    const removed = await deleteReminder(reminder.id);
    onClose();
    if (removed) {
      toast({ message: `Deleted "${removed.title}"`, actionLabel: "Undo", onAction: () => restoreReminder(removed) });
    }
  }

  return (
    <Sheet title={reminder ? "Edit reminder" : "New reminder"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor="reminder-title" className="text-base font-medium">
            Remind me to
          </label>
          <input
            id="reminder-title"
            autoFocus
            autoComplete="off"
            maxLength={TITLE_MAX}
            placeholder="Call mum"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-describedby={error ? errorId : undefined}
            aria-invalid={error && !title.trim() ? true : undefined}
            className={FIELD}
          />
        </div>

        <div>
          <label htmlFor="reminder-when" className="text-base font-medium">
            When
          </label>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Quick times">
            {quickTimes(opened, timeZone).map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setWhen(instantToLocalInput(q.at, timeZone))}
                className="h-12 rounded-full border border-control px-4 text-base hover:bg-canvas"
              >
                {q.label}
              </button>
            ))}
          </div>
          <input
            id="reminder-when"
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className={FIELD}
          />
        </div>

        <div>
          <label htmlFor="reminder-repeat" className="text-base font-medium">
            Repeat
          </label>
          <select id="reminder-repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)} className={FIELD}>
            {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => (
              <option key={r} value={r}>
                {REPEAT_LABEL[r]}
              </option>
            ))}
          </select>
        </div>

        {linked && (
          <p className="rounded-lg bg-canvas px-4 py-3 text-base">
            <span className="text-ink-soft">Linked to: </span>
            {linked}
          </p>
        )}

        {error && (
          <p id={errorId} role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}

        <div className="flex gap-3">
          {reminder && (
            <button type="button" onClick={() => void remove()} className="h-14 rounded-lg border border-accent px-5 text-base font-semibold text-accent">
              Delete
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
          >
            {reminder ? "Save changes" : "Set reminder"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
