import { compareMood, describeMoodLink } from "./correlate";
import { registerTool } from "../tools";

/** The one tool that connects modules, so it lives with the Brain. */
registerTool({
  name: "compare_mood_workout_days",
  description:
    "Compares the average journal mood on days the person worked out against other days (last 60 days). Use for questions about whether training and mood are connected. Says when there isn't enough data.",
  parameters: { type: "object", properties: {} },
  run: async (_args, ctx) => {
    const [entries, workouts] = await Promise.all([ctx.db.journal.toArray(), ctx.db.workouts.toArray()]);
    const comparison = compareMood(entries, new Set(workouts.map((w) => w.date)), ctx.today);
    if (!comparison) {
      return { enough_data: false, note: "Not enough days yet: this needs at least 3 journal days with a workout and 3 without, in the last 60 days." };
    }
    return {
      enough_data: true,
      window_days: 60,
      average_mood_on_workout_days: comparison.with,
      average_mood_on_other_days: comparison.without,
      workout_days_counted: comparison.withDays,
      other_days_counted: comparison.withoutDays,
      note: describeMoodLink("work out", comparison) ?? "The difference is too small to call a pattern.",
    };
  },
});

