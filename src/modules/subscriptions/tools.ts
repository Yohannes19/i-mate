import { formatCents } from "@/core/money";
import { registerTool } from "../tools";
import { periodWord, listSubscriptions } from "./repo";
import { daysBetween, monthlyCents, nextRenewal, sortSubscriptions, totals } from "./stats";

registerTool({
  name: "get_subscriptions",
  description:
    "The person's recurring charges (streaming, gym, insurance...): each one's name, price per period, cost per month, next charge date and whether it is active or paused, plus the total per month and per year for the active ones.",
  parameters: { type: "object", properties: {} },
  run: async (_args, ctx) => {
    const subs = sortSubscriptions(await listSubscriptions(ctx.db), ctx.today).slice(0, 25);
    const t = totals(subs);
    return {
      active_count: t.activeCount,
      total_per_month: formatCents(t.monthlyCents),
      total_per_month_cents: t.monthlyCents,
      total_per_year: formatCents(t.yearlyCents),
      total_per_year_cents: t.yearlyCents,
      subscriptions: subs.map((s) => {
        const next = nextRenewal(s, ctx.today);
        return {
          name: s.name,
          price: `${formatCents(s.amountCents)} per ${periodWord(s.period)}`,
          per_month: formatCents(monthlyCents(s)),
          active: s.active,
          next_charge: next,
          days_until_next_charge: daysBetween(ctx.today, next),
        };
      }),
    };
  },
});
