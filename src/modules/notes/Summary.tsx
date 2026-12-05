import { useLiveQuery } from "dexie-react-hooks";
import { arrangeNotes, listNotes, noteTitle } from "./repo";

export function NotesSummary() {
  const notes = useLiveQuery(() => listNotes(), []);
  if (!notes) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;
  if (notes.length === 0) return <p className="mt-1 text-base text-ink-soft">No notes yet</p>;
  const first = arrangeNotes(notes, "")[0];
  return (
    <>
      <p className="scoreboard mt-1 text-3xl">
        {notes.length} {notes.length === 1 ? "note" : "notes"}
      </p>
      <p className="mt-1 truncate text-base text-ink-soft">Latest: {noteTitle(first)}</p>
    </>
  );
}
