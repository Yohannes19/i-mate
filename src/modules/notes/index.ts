import { NoteIcon } from "@/app/icons";
import { db } from "@/core/db";
import { registerInsight } from "../insights";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { NotesPage } from "./NotesPage";
import { listNotes, noteTitle } from "./repo";
import { NotesSummary } from "./Summary";

registerLinkResolver("notes", async (id) => {
  const note = await db.notes.get(id);
  return note ? { label: noteTitle(note), to: "/notes" } : null;
});

// Only counts and titles go to the Brain, never the text of a note.
registerInsight({
  id: "notes",
  name: "Notes",
  keywords: ["note", "notes", "wrote", "write", "jot"],
  facts: async () => {
    const notes = await listNotes();
    if (notes.length === 0) return ["There are no notes yet."];
    const pinned = notes.filter((n) => n.pinned);
    return [`There are ${notes.length} notes, ${pinned.length} pinned.`];
  },
});

export const notes: AppModule = {
  id: "notes",
  name: "Notes",
  path: "/notes",
  Icon: NoteIcon,
  Page: NotesPage,
  Summary: NotesSummary,
};
