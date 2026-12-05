import { HabitIcon } from "@/app/icons";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { HabitsPage } from "./HabitsPage";
import { HabitsSummary } from "./Summary";
import { registerInsight } from "../insights";
import { listHabits } from "./repo";
import { bestStreak, currentStreak, doneInLast } from "./stats";

registerLinkResolver("habits", async (id) => {
  const habit = await db.habits.get(id);
  return habit ? { label: habit.name, to: "/habits" } : null;
});

registerInsight({
  id: "habits",
  name: "Habits",
  keywords: ["habit", "habits", "streak", "streaks", "daily", "routine", "consistent"],
  facts: async (today) => {
    const rows = await listHabits();
    if (rows.length === 0) return ["No habits are being tracked yet."];
    const facts = [`${rows.filter((r) => r.done.has(today)).length} of ${rows.length} habits are done today.`];
    for (const { habit, done } of rows) {
      facts.push(`"${habit.name}": ${currentStreak(done, today)}-day streak, best ${bestStreak(done)}, ${doneInLast(done, today, 7)} of the last 7 days.`);
    }
    return facts;
  },
});

export const habits: AppModule = {
  id: "habits",
  name: "Habits",
  path: "/habits",
  Icon: HabitIcon,
  Page: HabitsPage,
  Summary: HabitsSummary,
};
