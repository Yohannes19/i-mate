import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { NotificationPanel } from "@/app/Notifications";
import { PlusIcon } from "@/app/icons";
import { useToast } from "@/app/Toast";
import type { Reminder } from "@/core/db";
import { resolveLink, type ResolvedLink } from "@/modules/links";
import { ReminderSheet } from "./ReminderSheet";
import { listReminders, markDone, skipNext, snooze, undoDone } from "./repo";
import { deviceTimeZone, formatWhen, groupReminders, REPEAT_LABEL } from "./times";

/** The current time, refreshed every 30 seconds, so reminders move from "Today"
 * to "Earlier" by themselves while the screen is open. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function RemindersPage() {
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<{ kind: "add" } | { kind: "edit"; reminder: Reminder } | null>(() =>
    params.get("new") === "1" ? { kind: "add" } : null,
  );
  useEffect(() => {
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const reminders = useLiveQuery(() => listReminders(), []);
  const now = useNow();
  const timeZone = deviceTimeZone();
  const groups = reminders ? groupReminders(reminders, now, timeZone) : null;
  const empty = reminders !== undefined && reminders.length === 0;

  return (
    <>
      <h1 className="scoreboard text-5xl">Reminders</h1>

      <div className="mt-5">
        <NotificationPanel />
      </div>

      {empty && (
        <div className="mt-6 rounded-xl border border-dashed border-control px-5 py-10 text-center">
          <p className="scoreboard text-2xl">Nothing to remember</p>
          <p className="mt-1 text-base text-ink-soft">Add a reminder and it appears here.</p>
        </div>
      )}

      {groups && (
        <div className="mt-6 space-y-6">
          <Section title="Earlier" hint="Passed, and not yet dealt with" items={groups.earlier} now={now} tz={timeZone} onOpen={(r) => setSheet({ kind: "edit", reminder: r })} overdue />
          <Section title="Today" items={groups.today} now={now} tz={timeZone} onOpen={(r) => setSheet({ kind: "edit", reminder: r })} />
          <Section title="Tomorrow" items={groups.tomorrow} now={now} tz={timeZone} onOpen={(r) => setSheet({ kind: "edit", reminder: r })} />
          <Section title="Later" items={groups.later} now={now} tz={timeZone} onOpen={(r) => setSheet({ kind: "edit", reminder: r })} />
          {groups.done.length > 0 && (
            <details className="rounded-xl border border-rule bg-surface px-4">
              <summary className="flex min-h-14 cursor-pointer items-center text-base font-medium">
                Done ({groups.done.length})
              </summary>
              <ul className="pb-3">
                {groups.done.slice(0, 20).map((r) => (
                  <li key={r.id} className="flex min-h-12 items-center justify-between gap-3 text-ink-soft">
                    <span className="truncate line-through">{r.title}</span>
                    <button type="button" onClick={() => void undoDone(r.id)} className="h-12 shrink-0 rounded-lg px-3 text-base underline underline-offset-4">
                      Reopen
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => setSheet({ kind: "add" })}
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-5 z-20 flex h-14 items-center gap-2 rounded-full bg-primary px-6 text-lg font-semibold text-on-primary shadow-xl hover:bg-primary-hover lg:bottom-8 lg:right-8"
      >
        <PlusIcon />
        Add reminder
      </button>

      {sheet?.kind === "add" && <ReminderSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === "edit" && <ReminderSheet key={sheet.reminder.id} reminder={sheet.reminder} onClose={() => setSheet(null)} />}
    </>
  );
}

function Section({
  title,
  hint,
  items,
  now,
  tz,
  onOpen,
  overdue = false,
}: {
  title: string;
  hint?: string;
  items: Reminder[];
  now: number;
  tz: string;
  onOpen: (r: Reminder) => void;
  overdue?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="scoreboard text-3xl">{title}</h2>
      {hint && <p className="text-base text-ink-soft">{hint}</p>}
      <ul className="mt-3 space-y-3">
        {items.map((r) => (
          <ReminderRow key={r.id} reminder={r} now={now} tz={tz} onOpen={() => onOpen(r)} overdue={overdue} />
        ))}
      </ul>
    </section>
  );
}

function ReminderRow({
  reminder: r,
  now,
  tz,
  onOpen,
  overdue,
}: {
  reminder: Reminder;
  now: number;
  tz: string;
  onOpen: () => void;
  overdue: boolean;
}) {
  const toast = useToast();
  const [link, setLink] = useState<ResolvedLink | null>(null);
  useEffect(() => {
    let current = true;
    if (r.link) void resolveLink(r.link).then((resolved) => current && setLink(resolved));
    return () => {
      current = false;
    };
  }, [r.link]);

  const repeating = r.repeat !== "none";

  async function complete() {
    if (repeating) {
      await skipNext(r.id);
      toast({ message: `Skipped. Next: ${formatWhen(Date.now() + 1, Date.now(), tz)}` });
      return;
    }
    await markDone(r.id);
    toast({ message: `Done: ${r.title}`, actionLabel: "Undo", onAction: () => undoDone(r.id) });
  }

  return (
    <li className={`rounded-xl border bg-surface p-3 ${overdue ? "border-accent" : "border-rule"}`}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={repeating ? `Skip the next "${r.title}"` : `Mark "${r.title}" as done`}
          onClick={() => void complete()}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-control text-xl hover:bg-canvas"
        >
          <span aria-hidden="true">{repeating ? "↻" : "✓"}</span>
        </button>
        <button type="button" data-press="none" onClick={onOpen} className="min-w-0 flex-1 rounded-lg py-1 text-left hover:bg-canvas">
          <span className="block truncate text-lg font-medium">{r.title}</span>
          <span className={`num block text-base ${overdue ? "font-semibold text-accent" : "text-ink-soft"}`}>
            {formatWhen(r.dueAt, now, tz)}
            {repeating && <span className="font-sans text-ink-soft"> &middot; {REPEAT_LABEL[r.repeat]}</span>}
          </span>
        </button>
      </div>
      {link && (
        <Link to={link.to} className="mt-2 ml-14 inline-flex min-h-12 items-center text-base text-ink-soft underline underline-offset-4">
          About: {link.label}
        </Link>
      )}
      {overdue && !repeating && (
        <div className="ml-14 mt-1 flex flex-wrap gap-2">
          {[10, 60].map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => void snooze(r.id, minutes)}
              className="h-12 rounded-full border border-control px-4 text-base hover:bg-canvas"
            >
              Snooze {minutes === 60 ? "1 hour" : `${minutes} min`}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}
