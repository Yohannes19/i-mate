import { BrainIcon } from "@/app/icons";
import type { AppModule } from "../types";
import { BrainArt } from "./BrainArt";
import { BrainPage } from "./BrainPage";
import "./tools";

export const brain: AppModule = {
  id: "brain",
  name: "Brain",
  path: "/brain",
  Icon: BrainIcon,
  hero: BrainArt,
  Page: BrainPage,
};
