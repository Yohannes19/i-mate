import { BrainIcon } from "@/app/icons";
import type { AppModule } from "../types";
import { BrainPage } from "./BrainPage";

export const brain: AppModule = {
  id: "brain",
  name: "Brain",
  path: "/brain",
  Icon: BrainIcon,
  Page: BrainPage,
};
