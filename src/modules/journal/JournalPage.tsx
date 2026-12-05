import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import { formatDay } from "@/core/dates";
import type { JournalEntry } from "@/core/db";
import { useToday } from "@/core/useToday";
import { EntryForm } from "./EntryForm";
import { deleteEntry, listEntries, moodWord, restoreEntry } from "./repo";
import { averageMood, moodSeries, writingStreak } from "./stats";

export function JournalPage() {
  const [params, setParams] = useSearchParams();
  // "New entry" from the Home screen drops the cursor straight into the notes.
  const [focusNotes] = useState(() => params.get("new") === "1");
  useEffect(() => {
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const entries = useLiveQuery(() => listEntries(), []);
  const today = useToday();
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const toast = useToast();

  const todays = entries?.find((e) => e.date === today);
  const past = entries?.filter((e) => e.date !== today) ?? [];
  const series = entries ? moodSeries(entries, today, 14) : [];
  const average = entries ? averageMood(entries, today, 7) : null;
  const streak = entries ? writingStreak(entries, today) : 0;

  async function remove(entry: JournalEntry) {
    await deleteEntry(entry.date);
    setEditing(null);
    toast({ message: `Deleted the entry for ${formatDay(entry.date, today)}`, actionLabel: "Undo", onAction: () => restoreEntry(entry) });
  }

  return (
    <>
      <h1 className="scoreboard text-5xl">Journal</h1>
      <p className="mt-2 text-lg text-ink-soft">
        {streak > 0 ? `${streak}-day writing streak` : "A few lines a day. Only you can read them."}
      </p>

      {entries && (
        <section aria-label="Today" className="mt-6 rounded-2xl border border-rule bg-surface p-4">
          <h2 className="scoreboard text-3xl">Today</h2>
          <div className="mt-3">
            <EntryForm key={todays?.updatedAt ?? "new"} date={today} today={today} entry={todays} autoFocus={focusNotes} />
          </div>
        </section>
      )}

      {entries && entries.length > 0 && (
        <section aria-label="Mood, last 14 days" className="mt-6 rounded-2xl border border-rule bg-surface p-4">
          <h2 className="scoreboard text-3xl">Mood</h2>
          <p className="num text-base text-ink-soft">
            {average === null ? "No entries this week" : `This week: ${moodWord(Math.round(average))}, average ${average}`}
          </p>
          <ol className="mt-3 flex h-24 items-end gap-1">
            {series.map(({ date, mood }) => (
              <li key={date} className="flex h-full min-w-0 flex-1 items-end">
                <span className="sr-only">
                  {formatDay(date, today)}: {mood === null ? "no entry" : `${moodWord(mood)}, ${mood} of 5`}
                </span>
                <span
                  aria-hidden="true"
                  className={`block w-full rounded-t-sm ${mood === null ? "border-t border-dashed border-control" : "bg-primary"}`}
                  style={{ height: mood === null ? 2 : `${mood * 20}%` }}
                />
              </li>
            ))}
          </ol>
          <p className="mt-1 text-sm text-ink-soft" aria-hidden="true">
            Last 14 days. Taller is a better day.
          </p>
        </section>
      )}

      {past.length > 0 && (
        <section aria-label="Earlier entries" className="mt-6">
          <h2 className="scoreboard text-3xl">Earlier</h2>
          <ul className="mt-3 space-y-3">
            {past.map((entry) => (
              <li key={entry.date}>
                <button
                  type="button"
                  data-press="none"
                  onClick={() => setEditing(entry)}
                  className="block w-full rounded-xl border border-rule bg-surface p-4 text-left hover:bg-canvas"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-lg font-medium">{formatDay(entry.date, today)}</span>
                    <span className="num text-base text-ink-soft">
                      {entry.mood}/5 {moodWord(entry.mood)}
                    </span>
                  </span>
                  {entry.text && <span className="mt-1 line-clamp-2 block text-base text-ink-soft">{entry.text}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing && (
        <Sheet title={`Entry for ${formatDay(editing.date, today)}`} onClose={() => setEditing(null)}>
          <div className="space-y-4 px-5 py-5">
            <EntryForm date={editing.date} today={today} entry={editing} onSaved={() => setEditing(null)} />
            <button
              type="button"
              onClick={() => void remove(editing)}
              className="h-14 w-full rounded-lg border border-accent text-base font-semibold text-accent"
            >
              Delete this entry
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
