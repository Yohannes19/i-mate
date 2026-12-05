import { HabitIcon } from "@/app/icons";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { HabitsPage } from "./HabitsPage";
import { HabitsSummary } from "./Summary";

registerLinkResolver("habits", async (id) => {
  const habit = await db.habits.get(id);
  return habit ? { label: habit.name, to: "/habits" } : null;
});

export const habits: AppModule = {
  id: "habits",
  name: "Habits",
  path: "/habits",
  Icon: HabitIcon,
  Page: HabitsPage,
  Summary: HabitsSummary,
  quickAdd: { label: "Habit", to: "/habits?new=1" },
};
