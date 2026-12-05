import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { useToast } from "@/app/Toast";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { useToday } from "@/core/useToday";
import { deleteSession, finishIfDue, getActive, LABEL_MAX, listSessions, restoreSession, startFocus, stopEarly } from "./repo";
import { formatCountdown, formatMinutes, minutesInLast, minutesOn } from "./stats";

const PRESETS = [15, 25, 50] as const;

/** Re-reads the clock every second while `on` (a running timer), else not at all. */
function useClock(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const tick = () => setNow(Date.now());
    tick(); // don't show a stale time for the first half second
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

export function FocusPage() {
  const toast = useToast();
  const active = useLiveQuery(() => getActive());
  const sessions = useLiveQuery(() => listSessions(), []);
  const openTasks = useLiveQuery(() => db.tasks.filter((t) => !t.done).toArray(), []);
  const today = useToday();
  const running = active !== undefined;
  const now = useClock(running);

  const [minutes, setMinutes] = useState<number>(25);
  const [custom, setCustom] = useState("");
  const [label, setLabel] = useState("");
  const [taskId, setTaskId] = useState("");
  const [error, setError] = useState<string | null>(null);

  // When the time is up, record the session (and tell the person once).
  useEffect(() => {
    if (!active || now < active.endsAt) return;
    void finishIfDue(now).then((s) => s && toast({ message: `Focus session complete: ${formatMinutes(s.minutes)}` }));
  }, [active, now, toast]);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const chosen = custom.trim() === "" ? minutes : Number(custom);
    try {
      await startFocus({ minutes: chosen, label, taskId: taskId || null });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function stop() {
    const done = await stopEarly();
    toast({ message: done > 0 ? `Stopped. ${formatMinutes(done)} saved.` : "Stopped. Under a minute, so nothing was saved." });
  }

  const todayMinutes = sessions ? minutesOn(sessions, today) : 0;
  const weekMinutes = sessions ? minutesInLast(sessions, today, 7) : 0;

  return (
    <>
      <h1 className="scoreboard text-5xl">Focus</h1>

      {active ? (
        <section aria-label="Running session" className="mt-6 rounded-2xl border border-rule bg-surface p-6 text-center">
          <p className="text-lg text-ink-soft">{active.label || "Focus session"}</p>
          <p role="timer" aria-label="Time left" className="num mt-2 text-7xl font-medium">
            {formatCountdown(active.endsAt - now)}
          </p>
          <p className="mt-2 text-base text-ink-soft">Ends at {new Intl.DateTimeFormat("en-GB", { timeStyle: "short" }).format(active.endsAt)}. We&rsquo;ll nudge you then, even if the app is closed.</p>
          <button type="button" onClick={() => void stop()} className="mt-5 h-14 rounded-lg border border-control px-6 text-lg font-semibold hover:bg-canvas">
            Stop session
          </button>
        </section>
      ) : (
        <form onSubmit={start} className="mt-6 space-y-5 rounded-2xl border border-rule bg-surface p-5" noValidate>
          <fieldset>
            <legend className="text-base font-medium">Length</legend>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {PRESETS.map((p) => (
                <label
                  key={p}
                  className={`flex h-14 cursor-pointer items-center justify-center rounded-lg text-lg font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 ${
                    custom.trim() === "" && minutes === p ? "bg-primary text-on-primary" : "border border-control hover:bg-canvas"
                  }`}
                >
                  <input type="radio" name="length" value={p} checked={custom.trim() === "" && minutes === p} onChange={() => (setMinutes(p), setCustom(""))} className="sr-only" />
                  {p} min
                </label>
              ))}
            </div>
            <label htmlFor="focus-custom" className="mt-3 block text-base">
              Or a custom length, in minutes
            </label>
            <input
              id="focus-custom"
              inputMode="numeric"
              autoComplete="off"
              value={custom}
              onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))}
              className="num mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
            />
          </fieldset>

          <div>
            <label htmlFor="focus-label" className="text-base font-medium">
              Working on <span className="font-normal text-ink-soft">(optional)</span>
            </label>
            <input id="focus-label" autoComplete="off" maxLength={LABEL_MAX} value={label} onChange={(e) => setLabel(e.target.value)} className="mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg" />
          </div>

          {openTasks && openTasks.length > 0 && (
            <div>
              <label htmlFor="focus-task" className="text-base font-medium">
                Pick from your tasks <span className="font-normal text-ink-soft">(optional)</span>
              </label>
              <select
                id="focus-task"
                value={taskId}
                onChange={(e) => {
                  setTaskId(e.target.value);
                  const task = openTasks.find((t) => t.id === e.target.value);
                  if (task) setLabel(task.title.slice(0, LABEL_MAX));
                }}
                className="mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
              >
                <option value="">No task</option>
                {openTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
              {error}
            </p>
          )}
          <button type="submit" className="h-14 w-full rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
            Start focus
          </button>
        </form>
      )}

      <section aria-label="Totals" className="mt-6 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-rule bg-surface p-4">
          <p className="text-base text-ink-soft">Today</p>
          <p className="scoreboard text-3xl">{formatMinutes(todayMinutes)}</p>
        </div>
        <div className="rounded-xl border border-rule bg-surface p-4">
          <p className="text-base text-ink-soft">Last 7 days</p>
          <p className="scoreboard text-3xl">{formatMinutes(weekMinutes)}</p>
        </div>
      </section>

      {sessions && sessions.length > 0 && (
        <section aria-label="Recent sessions" className="mt-6">
          <h2 className="scoreboard text-3xl">Recent</h2>
          <ul className="mt-3 space-y-2">
            {sessions.slice(0, 10).map((s) => (
              <li key={s.id} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-rule bg-surface px-4">
                <span className="min-w-0">
                  <span className="block truncate text-lg">{s.label || "Focus session"}</span>
                  <span className="num block text-base text-ink-soft">
                    {formatDay(s.date, today)} &middot; {formatMinutes(s.minutes)}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Delete session: ${s.label || "Focus session"}, ${formatDay(s.date, today)}`}
                  onClick={async () => {
                    const gone = await deleteSession(s.id);
                    if (gone) toast({ message: "Session deleted", actionLabel: "Undo", onAction: () => restoreSession(gone) });
                  }}
                  className="h-12 shrink-0 rounded-lg px-3 text-base underline underline-offset-4"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
