import { DumbbellIcon } from "@/app/icons";
import type { AppModule } from "../types";
import { FitnessPage } from "./FitnessPage";
import { FitnessHomeCard } from "./HomeCard";
import { WorkoutPage } from "./WorkoutPage";

export const fitness: AppModule = {
  id: "fitness",
  name: "Fitness",
  path: "/fitness",
  Icon: DumbbellIcon,
  Page: FitnessPage,
  HomeCard: FitnessHomeCard,
  routes: [{ path: "/fitness/workout/:id", Element: WorkoutPage }],
};
