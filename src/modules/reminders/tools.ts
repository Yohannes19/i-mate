import { readEnum, readInt, registerTool } from "../tools";
import { listReminders } from "./repo";
import { deviceTimeZone, formatWhen, groupReminders, REPEAT_LABEL } from "./times";

registerTool({
  name: "get_reminders",
  description: "The person's reminders: 'upcoming' (not yet due, soonest first) or 'missed' (passed and not dealt with). Returns each title, when it is due and how it repeats.",
  parameters: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["upcoming", "missed"], description: "Default upcoming." },
      limit: { type: "integer", description: "How many to return, 1 to 20. Default 10." },
    },
  },
  run: async (args, ctx) => {
    const scope = readEnum(args.scope, "scope", ["upcoming", "missed"] as const, "upcoming");
    const limit = readInt(args.limit, "limit", 1, 20, 10);
    const tz = deviceTimeZone();
    const g = groupReminders(await listReminders(ctx.db), ctx.now, tz);
    const rows = scope === "missed" ? g.earlier : [...g.today, ...g.tomorrow, ...g.later];
    return {
      scope,
      count: rows.length,
      reminders: rows.slice(0, limit).map((r) => ({ title: r.title, when: formatWhen(r.dueAt, ctx.now, tz), repeats: REPEAT_LABEL[r.repeat] })),
    };
  },
});
