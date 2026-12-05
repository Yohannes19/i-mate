import { useLiveQuery } from "dexie-react-hooks";
import { useToday } from "@/core/useToday";
import { listEntries, moodWord } from "./repo";
import { writingStreak } from "./stats";

export function JournalSummary() {
  const entries = useLiveQuery(() => listEntries(), []);
  const today = useToday();
  if (!entries) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;

  const todays = entries.find((e) => e.date === today);
  const streak = writingStreak(entries, today);
  return (
    <>
      <p className="scoreboard mt-1 text-3xl">{todays ? `Today: ${moodWord(todays.mood)}` : "Not written yet"}</p>
      <p className="mt-1 text-base text-ink-soft">
        {streak > 0 ? `${streak}-day streak` : entries.length === 0 ? "Write your first entry" : "A few lines is enough"}
      </p>
    </>
  );
}
