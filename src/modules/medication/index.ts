import { PillIcon } from "@/app/icons";
import { addDays } from "@/core/dates";
import { db } from "@/core/db";
import { registerInsight } from "../insights";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { listDoseLogs, listMedications } from "./repo";
import { MedicationPage } from "./MedicationPage";
import { adherence, dosesLeftToday } from "./stats";
import "./tools";

registerLinkResolver("medication", async (id) => {
  const med = await db.medications.get(id);
  return med ? { label: med.name, to: "/medication" } : null;
});

registerInsight({
  id: "medication",
  name: "Medication",
  keywords: ["medication", "medicine", "pill", "pills", "vitamin", "supplement", "dose", "took", "taken"],
  facts: async (today) => {
    const meds = (await listMedications()).filter((m) => m.active);
    if (meds.length === 0) return ["No medication is tracked yet."];
    const logs = await listDoseLogs(addDays(today, -6));
    const a = adherence(meds, logs, today, 7);
    const left = dosesLeftToday(meds, logs, today);
    return [
      left === 0 ? "All of today's doses are taken." : `${left} ${left === 1 ? "dose is" : "doses are"} still to take today.`,
      a.percent === null ? "Nothing was expected in the last 7 days." : `Doses taken over the last 7 days: ${a.taken} of ${a.expected} (${a.percent}%).`,
    ];
  },
});

export const medication: AppModule = {
  id: "medication",
  name: "Medication",
  path: "/medication",
  Icon: PillIcon,
  Page: MedicationPage,
};
