import { BookIcon } from "@/app/icons";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { JournalPage } from "./JournalPage";
import { moodWord } from "./repo";
import { JournalSummary } from "./Summary";
import { registerInsight } from "../insights";
import { listEntries } from "./repo";
import { averageMood, writingStreak } from "./stats";

// An entry's id is its date.
registerLinkResolver("journal", async (date) => {
  const entry = await db.journal.get(date);
  return entry ? { label: `${formatDay(entry.date)} · ${moodWord(entry.mood)}`, to: "/journal" } : null;
});

registerInsight({
  id: "journal",
  name: "Journal",
  keywords: ["mood", "journal", "feel", "feeling", "felt", "day", "diary", "happy", "sad"],
  facts: async (today) => {
    const entries = await listEntries();
    if (entries.length === 0) return ["The journal has no entries yet."];
    const avg = averageMood(entries, today, 7);
    const todays = entries.find((e) => e.date === today);
    return [
      avg === null ? "No journal entries in the last 7 days." : `Average mood over the last 7 days: ${avg} out of 5.`,
      todays ? `Today's mood: ${moodWord(todays.mood)}.` : "Nothing is written for today yet.",
      `Journal writing streak: ${writingStreak(entries, today)} days.`,
    ];
  },
});

export const journal: AppModule = {
  id: "journal",
  name: "Journal",
  path: "/journal",
  Icon: BookIcon,
  Page: JournalPage,
  Summary: JournalSummary,
};
