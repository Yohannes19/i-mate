import { useLiveQuery } from "dexie-react-hooks";
import { useToday } from "@/core/useToday";
import { listHabits } from "./repo";
import { currentStreak } from "./stats";

export function HabitsSummary() {
  const rows = useLiveQuery(() => listHabits(), []);
  const today = useToday();
  if (!rows) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;
  if (rows.length === 0) return <p className="mt-1 text-base text-ink-soft">No habits yet</p>;

  const doneToday = rows.filter((r) => r.done.has(today)).length;
  const best = Math.max(...rows.map((r) => currentStreak(r.done, today)));
  return (
    <>
      <p className="scoreboard mt-1 text-3xl">
        {doneToday} of {rows.length} <span className="text-ink-soft">today</span>
      </p>
      <p className="num mt-1 text-base text-ink-soft">{best > 0 ? `Longest streak: ${best} ${best === 1 ? "day" : "days"}` : "Start a streak today"}</p>
    </>
  );
}
