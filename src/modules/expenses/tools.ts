import { CATEGORIES } from "@/core/db";
import { formatCents } from "@/core/money";
import { readEnum, readInt, readMonth, readOptionalEnum, registerTool } from "../tools";
import { CATEGORY_LABEL } from "./labels";
import { expensesInMonth, getBudget } from "./repo";
import { budgetStatus, byCategory, totalCents } from "./stats";

const month = { type: "string", description: "The month as YYYY-MM, for example 2026-12. Defaults to the current month." };
const category = { type: "string", enum: [...CATEGORIES], description: "Only this category." };

registerTool({
  name: "get_spending",
  description:
    "Total spending in euros for one calendar month, with the count of expenses and a breakdown by category (biggest first). Use for any question about how much was spent, on what, or which category is biggest.",
  parameters: { type: "object", properties: { month, category } },
  run: async (args, ctx) => {
    const m = readMonth(args.month, ctx.today);
    const only = readOptionalEnum(args.category, "category", CATEGORIES);
    const rows = (await expensesInMonth(m, ctx.db)).filter((e) => !only || e.category === only);
    return {
      month: m,
      ...(only ? { category: only } : {}),
      total: formatCents(totalCents(rows)),
      total_cents: totalCents(rows),
      expense_count: rows.length,
      by_category: byCategory(rows).map((c) => ({ category: CATEGORY_LABEL[c.category], total: formatCents(c.cents), total_cents: c.cents, count: c.count, percent: c.percent })),
    };
  },
});

registerTool({
  name: "get_budget_status",
  description: "The monthly budget for the current month: the budget, how much is spent, how much is left, and whether it is exceeded. Says so if no budget is set.",
  parameters: { type: "object", properties: {} },
  run: async (_args, ctx) => {
    const m = readMonth(undefined, ctx.today);
    const budget = await getBudget(ctx.db);
    if (!budget) return { month: m, budget: null, note: "No monthly budget is set." };
    const spent = totalCents(await expensesInMonth(m, ctx.db));
    const s = budgetStatus(spent, budget);
    return {
      month: m,
      budget: formatCents(budget),
      spent: formatCents(spent),
      left: formatCents(Math.max(0, s.leftCents)),
      over_budget: s.over,
      ...(s.over ? { over_by: formatCents(-s.leftCents) } : {}),
      percent_used: Math.round((spent / budget) * 100),
    };
  },
});

registerTool({
  name: "list_expenses",
  description:
    "Individual expenses in a month (date, amount, category; the notes are never included). Use to find the biggest or most recent purchases. Sorted newest first, or largest first.",
  parameters: {
    type: "object",
    properties: {
      month,
      category,
      sort: { type: "string", enum: ["newest", "largest"], description: "Default newest." },
      limit: { type: "integer", description: "How many to return, 1 to 20. Default 10." },
    },
  },
  run: async (args, ctx) => {
    const m = readMonth(args.month, ctx.today);
    const only = readOptionalEnum(args.category, "category", CATEGORIES);
    const sort = readEnum(args.sort, "sort", ["newest", "largest"] as const, "newest");
    const limit = readInt(args.limit, "limit", 1, 20, 10);
    let rows = (await expensesInMonth(m, ctx.db)).filter((e) => !only || e.category === only);
    if (sort === "largest") rows = [...rows].sort((a, b) => b.amountCents - a.amountCents);
    return {
      month: m,
      shown: Math.min(limit, rows.length),
      of: rows.length,
      expenses: rows.slice(0, limit).map((e) => ({ date: e.date, amount: formatCents(e.amountCents), amount_cents: e.amountCents, category: CATEGORY_LABEL[e.category] })),
    };
  },
});
