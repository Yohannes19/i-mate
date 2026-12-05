import { BookIcon } from "@/app/icons";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { JournalPage } from "./JournalPage";
import { moodWord } from "./repo";
import { JournalSummary } from "./Summary";

// An entry's id is its date.
registerLinkResolver("journal", async (date) => {
  const entry = await db.journal.get(date);
  return entry ? { label: `${formatDay(entry.date)} · ${moodWord(entry.mood)}`, to: "/journal" } : null;
});

export const journal: AppModule = {
  id: "journal",
  name: "Journal",
  path: "/journal",
  Icon: BookIcon,
  Page: JournalPage,
  Summary: JournalSummary,
  quickAdd: { label: "Journal", to: "/journal?new=1" },
};
