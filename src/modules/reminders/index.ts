import { BellIcon } from "@/app/icons";
import { db } from "@/core/db";
import type { AppModule } from "../types";
import { RemindersPage } from "./RemindersPage";
import { RemindersSummary } from "./Summary";
import { registerLinkResolver } from "../links";
import { deviceTimeZone, formatWhen } from "./times";
import { registerInsight } from "../insights";
import { listReminders } from "./repo";
import { groupReminders } from "./times";

registerLinkResolver("reminders", async (id) => {
  const reminder = await db.reminders.get(id);
  return reminder ? { label: `${reminder.title} · ${formatWhen(reminder.dueAt, Date.now(), deviceTimeZone())}`, to: "/reminders" } : null;
});

registerInsight({
  id: "reminders",
  name: "Reminders",
  keywords: ["remind", "reminder", "reminders", "remember", "due", "missed", "upcoming"],
  facts: async () => {
    const now = Date.now();
    const g = groupReminders(await listReminders(), now, deviceTimeZone());
    const next = [...g.today, ...g.tomorrow, ...g.later][0];
    const facts = [`${g.earlier.length} missed reminders, ${g.today.length} more today.`];
    if (next) facts.push(`The next reminder is "${next.title}", ${formatWhen(next.dueAt, now, deviceTimeZone())}.`);
    return facts;
  },
});

export const reminders: AppModule = {
  id: "reminders",
  name: "Reminders",
  path: "/reminders",
  Icon: BellIcon,
  Page: RemindersPage,
  Summary: RemindersSummary,
  tab: true,
};
