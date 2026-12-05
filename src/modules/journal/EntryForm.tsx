import { useId, useState } from "react";
import { useToast } from "@/app/Toast";
import type { ISODate } from "@/core/dates";
import type { JournalEntry } from "@/core/db";
import { MOODS, saveEntry, TEXT_MAX } from "./repo";

/** Mood + a few lines for one day. Used inline for today and in a sheet for older days. */
export function EntryForm({
  date,
  today,
  entry,
  autoFocus = false,
  onSaved,
}: {
  date: ISODate;
  today: ISODate;
  entry?: JournalEntry;
  autoFocus?: boolean;
  onSaved?: () => void;
}) {
  const toast = useToast();
  const group = useId();
  const [mood, setMood] = useState<number | null>(entry?.mood ?? null);
  const [text, setText] = useState(entry?.text ?? "");
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await saveEntry({ date, mood, text }, today);
      toast({ message: "Saved" });
      onSaved?.();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4" noValidate>
      <fieldset>
        <legend className="text-base font-medium">How was the day?</legend>
        <div className="mt-2 grid grid-cols-5 gap-2">
          {MOODS.map(({ value, word }) => (
            <label
              key={value}
              className={`flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-lg px-1 text-center text-sm font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 ${
                mood === value ? "bg-primary text-on-primary" : "border border-control hover:bg-canvas"
              }`}
            >
              <input
                type="radio"
                name={group}
                value={value}
                checked={mood === value}
                onChange={() => setMood(value)}
                className="sr-only"
              />
              <span className="num text-lg" aria-hidden="true">
                {value}
              </span>
              {word}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor={`${group}-text`} className="text-base font-medium">
          Notes <span className="font-normal text-ink-soft">(optional)</span>
        </label>
        <textarea
          id={`${group}-text`}
          autoFocus={autoFocus}
          rows={5}
          maxLength={TEXT_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What happened? What are you grateful for?"
          className="mt-1.5 block w-full rounded-lg border border-control bg-surface px-4 py-3 text-lg leading-relaxed"
        />
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
          {error}
        </p>
      )}
      <button type="submit" className="h-14 w-full rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
        {entry ? "Update entry" : "Save entry"}
      </button>
    </form>
  );
}
