import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { PlusIcon } from "@/app/icons";
import { useToast } from "@/app/Toast";
import { formatDay, type ISODate } from "@/core/dates";
import type { Habit } from "@/core/db";
import { useToday } from "@/core/useToday";
import { ReminderSheet } from "@/modules/reminders/ReminderSheet";
import { deviceTimeZone, quickTimes } from "@/modules/reminders/times";
import { HabitSheet } from "./HabitSheet";
import { listHabits, toggleCheck } from "./repo";
import { bestStreak, currentStreak, doneInLast, lastDays } from "./stats";

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "narrow" });
const dayLetter = (iso: ISODate) => WEEKDAY.format(new Date(`${iso}T12:00:00`));

export function HabitsPage() {
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<{ kind: "add" } | { kind: "edit"; habit: Habit } | null>(() =>
    params.get("new") === "1" ? { kind: "add" } : null,
  );
  const [remindAt, setRemindAt] = useState<{ habit: Habit; at: number } | null>(null);
  useEffect(() => {
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const rows = useLiveQuery(() => listHabits(), []);
  const today = useToday();
  const toast = useToast();

  async function toggle(habit: Habit, date: ISODate) {
    try {
      await toggleCheck(habit.id, date, today);
    } catch (e) {
      toast({ message: (e as Error).message });
    }
  }

  return (
    <>
      <h1 className="scoreboard text-5xl">Habits</h1>
      <p className="mt-2 text-lg text-ink-soft">Small things, done on most days.</p>

      {rows && rows.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-control px-5 py-10 text-center">
          <p className="scoreboard text-2xl">No habits yet</p>
          <p className="mt-1 text-base text-ink-soft">Pick one small thing to do every day, and tick it off here.</p>
        </div>
      )}

      <ul className="mt-6 space-y-4" aria-label="Habits">
        {rows?.map(({ habit, done }) => {
          const streak = currentStreak(done, today);
          const best = bestStreak(done);
          const doneToday = done.has(today);
          return (
            <li key={habit.id} className="rounded-2xl border border-rule bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <button type="button" data-press="none" onClick={() => setSheet({ kind: "edit", habit })} className="min-w-0 flex-1 rounded-lg text-left">
                  <span className="scoreboard block truncate text-3xl">{habit.name}</span>
                  <span className="num block text-base text-ink-soft">
                    {streak > 0 ? `${streak}-day streak` : "No streak yet"}
                    {best > streak ? ` · best ${best}` : ""} &middot; {doneInLast(done, today, 7)} of 7 this week
                  </span>
                </button>
              </div>

              <button
                type="button"
                aria-pressed={doneToday}
                aria-label={`Done today: ${habit.name}`}
                onClick={() => void toggle(habit, today)}
                className={`mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-lg text-lg font-semibold ${
                  doneToday ? "bg-primary text-on-primary" : "border-2 border-control hover:bg-canvas"
                }`}
              >
                <span aria-hidden="true">{doneToday ? "✓" : "○"}</span>
                {doneToday ? "Done today" : "Mark done today"}
              </button>

              <ol className="mt-3 flex gap-1" aria-label={`${habit.name}, last 7 days`}>
                {lastDays(today, 7).map((date) => {
                  const on = done.has(date);
                  return (
                    <li key={date} className="min-w-0 flex-1">
                      <button
                        type="button"
                        aria-pressed={on}
                        aria-label={`${habit.name}: ${formatDay(date, today)}`}
                        onClick={() => void toggle(habit, date)}
                        className={`flex h-12 w-full flex-col items-center justify-center rounded-md text-sm ${
                          on ? "bg-primary text-on-primary" : "border border-control hover:bg-canvas"
                        }`}
                      >
                        <span aria-hidden="true">{on ? "✓" : dayLetter(date)}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>

              <button
                type="button"
                onClick={() => setRemindAt({ habit, at: quickTimes(Date.now(), deviceTimeZone())[1].at })}
                className="mt-2 inline-flex min-h-12 items-center text-base text-ink-soft underline underline-offset-4"
              >
                Remind me every day
              </button>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={() => setSheet({ kind: "add" })}
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-5 z-20 flex h-14 items-center gap-2 rounded-full bg-primary px-6 text-lg font-semibold text-on-primary shadow-xl hover:bg-primary-hover lg:bottom-8 lg:right-8"
      >
        <PlusIcon />
        Add habit
      </button>

      {sheet?.kind === "add" && <HabitSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === "edit" && <HabitSheet key={sheet.habit.id} habit={sheet.habit} onClose={() => setSheet(null)} />}
      {remindAt && (
        <ReminderSheet
          prefill={{ title: remindAt.habit.name, dueAt: remindAt.at, repeat: "daily", link: { module: "habits", id: remindAt.habit.id } }}
          onClose={() => setRemindAt(null)}
        />
      )}
    </>
  );
}
