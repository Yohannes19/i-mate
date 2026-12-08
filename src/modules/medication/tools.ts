import { addDays } from "@/core/dates";
import { readInt, registerTool } from "../tools";
import { listDoseLogs, listMedications } from "./repo";
import { adherence, dosesLeftToday, takenToday } from "./stats";

registerTool({
  name: "get_medications",
  description:
    "The person's regular medication and supplements: for each one its name, how many times a day it is taken, and how many doses were taken today; plus how many doses are still left today and the share of expected doses taken over recent days. Dose strengths are never included.",
  parameters: { type: "object", properties: { days_back: { type: "integer", description: "Days for the adherence figure, 1 to 90. Default 7." } } },
  run: async (args, ctx) => {
    const days = readInt(args.days_back, "days_back", 1, 90, 7);
    const [meds, logs] = await Promise.all([listMedications(ctx.db), listDoseLogs(addDays(ctx.today, -(days - 1)), ctx.db)]);
    const today = takenToday(logs, ctx.today);
    const a = adherence(meds, logs, ctx.today, days);
    return {
      active_count: meds.filter((m) => m.active).length,
      doses_left_today: dosesLeftToday(meds, logs, ctx.today),
      adherence_days: days,
      doses_expected: a.expected,
      doses_taken: a.taken,
      percent_taken: a.percent,
      medications: meds.slice(0, 20).map((m) => ({ name: m.name, times_per_day: m.perDay, taken_today: today.get(m.id) ?? 0, active: m.active })),
    };
  },
});
