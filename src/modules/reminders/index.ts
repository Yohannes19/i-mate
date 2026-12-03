import { BellIcon } from "@/app/icons";
import { db } from "@/core/db";
import type { AppModule } from "../types";
import { RemindersPage } from "./RemindersPage";
import { RemindersSummary } from "./Summary";
import { registerLinkResolver } from "../links";
import { deviceTimeZone, formatWhen } from "./times";

registerLinkResolver("reminders", async (id) => {
  const reminder = await db.reminders.get(id);
  return reminder ? { label: `${reminder.title} · ${formatWhen(reminder.dueAt, Date.now(), deviceTimeZone())}`, to: "/reminders" } : null;
});

export const reminders: AppModule = {
  id: "reminders",
  name: "Reminders",
  path: "/reminders",
  Icon: BellIcon,
  Page: RemindersPage,
  Summary: RemindersSummary,
  quickAdd: { label: "Reminder", to: "/reminders?new=1" },
};
