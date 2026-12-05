import { BellIcon } from "@/app/icons";
import { db } from "@/core/db";
import type { AppModule } from "../types";
import { RemindersPage } from "./RemindersPage";
import { registerLinkResolver } from "../links";
import { deviceTimeZone, formatWhen } from "./times";
import { registerInsight } from "../insights";
import { listReminders } from "./repo";
import { groupReminders } from "./times";
import "./tools";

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
    const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
    const facts = [`${n(g.earlier.length, "missed reminder")}, ${g.today.length} more today.`];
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
  tab: true,
};
