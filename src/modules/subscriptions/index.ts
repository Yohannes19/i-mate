import { RepeatIcon } from "@/app/icons";
import { db } from "@/core/db";
import { formatCents } from "@/core/money";
import { registerInsight } from "../insights";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { listSubscriptions, periodWord } from "./repo";
import { daysBetween, nextRenewal, sortSubscriptions, totals } from "./stats";
import { SubscriptionsPage } from "./SubscriptionsPage";
import "./tools";

registerLinkResolver("subscriptions", async (id) => {
  const sub = await db.subscriptions.get(id);
  return sub ? { label: `${sub.name} · ${formatCents(sub.amountCents)} / ${periodWord(sub.period)}`, to: "/subscriptions" } : null;
});

registerInsight({
  id: "subscriptions",
  name: "Subscriptions",
  keywords: ["subscription", "subscriptions", "renew", "renews", "recurring", "netflix", "membership", "charged"],
  facts: async (today) => {
    const subs = await listSubscriptions();
    if (subs.length === 0) return ["No subscriptions are tracked yet."];
    const t = totals(subs);
    const soon = sortSubscriptions(subs, today).filter((s) => s.active && daysBetween(today, nextRenewal(s, today)) <= 7);
    return [
      `${t.activeCount} active subscriptions cost ${formatCents(t.monthlyCents)} a month (${formatCents(t.yearlyCents)} a year).`,
      soon.length === 0 ? "Nothing renews in the next 7 days." : `Renewing within 7 days: ${soon.map((s) => s.name).join(", ")}.`,
    ];
  },
});

export const subscriptions: AppModule = {
  id: "subscriptions",
  name: "Subscriptions",
  path: "/subscriptions",
  Icon: RepeatIcon,
  Page: SubscriptionsPage,
};
