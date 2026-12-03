import { DumbbellIcon } from "@/app/icons";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { FitnessPage } from "./FitnessPage";
import { FitnessSummary } from "./Summary";
import { WorkoutPage } from "./WorkoutPage";

// Other modules can point at a workout (for example "train again" reminders).
registerLinkResolver("fitness", async (id) => {
  const workout = await db.workouts.get(id);
  if (!workout) return null;
  return { label: `${workout.name || "Workout"} · ${formatDay(workout.date)}`, to: `/fitness/workout/${workout.id}` };
});

export const fitness: AppModule = {
  id: "fitness",
  name: "Fitness",
  path: "/fitness",
  Icon: DumbbellIcon,
  Page: FitnessPage,
  Summary: FitnessSummary,
  quickAdd: { label: "Workout", to: "/fitness?new=1" },
  routes: [{ path: "/fitness/workout/:id", Element: WorkoutPage }],
};
