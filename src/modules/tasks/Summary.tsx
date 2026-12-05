import { useLiveQuery } from "dexie-react-hooks";
import { useToday } from "@/core/useToday";
import { groupTasks, listTasks } from "./repo";

export function TasksSummary() {
  const tasks = useLiveQuery(() => listTasks(), []);
  const today = useToday();
  if (!tasks) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;

  const g = groupTasks(tasks, today);
  const open = g.overdue.length + g.today.length + g.upcoming.length + g.someday.length;
  return (
    <>
      {g.overdue.length > 0 && <p className="scoreboard mt-1 text-3xl text-accent">{g.overdue.length} overdue</p>}
      <p className="num mt-1 text-base text-ink-soft">
        {open === 0
          ? "All clear"
          : `${g.today.length} due today · ${open} open`}
      </p>
    </>
  );
}
