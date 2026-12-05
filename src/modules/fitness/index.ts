import { DumbbellIcon } from "@/app/icons";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { FitnessPage } from "./FitnessPage";
import { FitnessSummary } from "./Summary";
import { WorkoutPage } from "./WorkoutPage";
import { addDays } from "@/core/dates";
import { registerInsight } from "../insights";
import { listWorkouts } from "./repo";

// Other modules can point at a workout (for example "train again" reminders).
registerLinkResolver("fitness", async (id) => {
  const workout = await db.workouts.get(id);
  if (!workout) return null;
  return { label: `${workout.name || "Workout"} · ${formatDay(workout.date)}`, to: `/fitness/workout/${workout.id}` };
});

registerInsight({
  id: "fitness",
  name: "Fitness",
  keywords: ["workout", "workouts", "gym", "train", "training", "lift", "lifting", "exercise", "fitness", "bench", "squat"],
  facts: async (today) => {
    const workouts = await listWorkouts();
    if (workouts.length === 0) return ["No workouts have been logged yet."];
    const week = workouts.filter((w) => w.date >= addDays(today, -6)).length;
    const last = workouts[0];
    return [`${week} workouts in the last 7 days.`, `The most recent workout was "${last.name || "Workout"}" on ${last.date}.`];
  },
});

export const fitness: AppModule = {
  id: "fitness",
  name: "Fitness",
  path: "/fitness",
  Icon: DumbbellIcon,
  Page: FitnessPage,
  Summary: FitnessSummary,
  tab: true,
  routes: [{ path: "/fitness/workout/:id", Element: WorkoutPage }],
};
