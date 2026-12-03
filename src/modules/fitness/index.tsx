import { DumbbellIcon } from "@/app/icons";
import type { AppModule } from "../types";

function FitnessPage() {
  return (
    <>
      <h1 className="scoreboard text-5xl">Fitness</h1>
      <p className="mt-3 text-lg text-ink-soft">Coming up next.</p>
    </>
  );
}

function FitnessHomeCard() {
  return null;
}

export const fitness: AppModule = {
  id: "fitness",
  name: "Fitness",
  path: "/fitness",
  Icon: DumbbellIcon,
  Page: FitnessPage,
  HomeCard: FitnessHomeCard,
};
