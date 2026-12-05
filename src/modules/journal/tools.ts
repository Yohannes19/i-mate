import { addDays } from "@/core/dates";
import { readInt, registerTool } from "../tools";
import { listEntries, moodWord } from "./repo";
import { averageMood, writingStreak } from "./stats";

registerTool({
  name: "get_mood",
  description:
    "Mood from the journal for recent days: each day's mood from 1 (rough) to 5 (great), the average, and the writing streak. The text of journal entries is never included.",
  parameters: { type: "object", properties: { days_back: { type: "integer", description: "How many days back, 1 to 90. Default 14." } } },
  run: async (args, ctx) => {
    const days = readInt(args.days_back, "days_back", 1, 90, 14);
    const from = addDays(ctx.today, -(days - 1));
    const all = await listEntries(ctx.db);
    const entries = all.filter((e) => e.date >= from && e.date <= ctx.today);
    return {
      from,
      to: ctx.today,
      entries_written: entries.length,
      average_mood: averageMood(all, ctx.today, days),
      writing_streak_days: writingStreak(all, ctx.today),
      days: entries.map((e) => ({ date: e.date, mood: e.mood, mood_word: moodWord(e.mood) })),
    };
  },
});
