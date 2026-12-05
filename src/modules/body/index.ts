import { ScaleIcon } from "@/app/icons";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { formatKg } from "@/core/weight";
import { registerInsight } from "../insights";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { BodyPage } from "./BodyPage";
import { listWeights } from "./repo";
import { changeOver, formatChange } from "./stats";
import { BodySummary } from "./Summary";

registerLinkResolver("body", async (date) => {
  const entry = await db.weights.get(date);
  return entry ? { label: `${formatKg(entry.grams)} · ${formatDay(entry.date)}`, to: "/body" } : null;
});

registerInsight({
  id: "body",
  name: "Body",
  keywords: ["weight", "weigh", "weighed", "kg", "body", "lose", "lost", "gain", "scale"],
  facts: async (today) => {
    const entries = await listWeights();
    if (entries.length === 0) return ["No weight has been logged yet."];
    const change = changeOver(entries, today, 30);
    return [
      `Latest weight: ${formatKg(entries[0].grams)} on ${entries[0].date}.`,
      change === null ? "Not enough weigh-ins for a 30-day trend." : `Change over the last 30 days: ${formatChange(change)}.`,
    ];
  },
});

export const body: AppModule = {
  id: "body",
  name: "Body",
  path: "/body",
  Icon: ScaleIcon,
  Page: BodyPage,
  Summary: BodySummary,
};
