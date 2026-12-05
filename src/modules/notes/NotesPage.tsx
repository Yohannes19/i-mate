import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { PlusIcon } from "@/app/icons";
import type { Note } from "@/core/db";
import { NoteSheet } from "./NoteSheet";
import { arrangeNotes, listNotes, noteTitle } from "./repo";

export function NotesPage() {
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<{ kind: "add" } | { kind: "edit"; note: Note } | null>(() =>
    params.get("new") === "1" ? { kind: "add" } : null,
  );
  useEffect(() => {
    if (params.has("new")) setParams({}, { replace: true });
  }, [params, setParams]);

  const notes = useLiveQuery(() => listNotes(), []);
  const [query, setQuery] = useState("");
  const shown = notes ? arrangeNotes(notes, query) : [];

  return (
    <>
      <h1 className="scoreboard text-5xl">Notes</h1>

      {notes && notes.length > 0 && (
        <div className="mt-5">
          <label htmlFor="note-search" className="sr-only">
            Search notes
          </label>
          <input
            id="note-search"
            type="search"
            autoComplete="off"
            placeholder="Search notes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
          />
        </div>
      )}

      {notes && notes.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-control px-5 py-10 text-center">
          <p className="scoreboard text-2xl">No notes yet</p>
          <p className="mt-1 text-base text-ink-soft">Jot down anything you want to find again.</p>
        </div>
      )}
      {notes && notes.length > 0 && shown.length === 0 && (
        <p className="mt-6 text-lg" role="status">
          No notes match &ldquo;{query.trim()}&rdquo;.
        </p>
      )}

      <ul className="mt-5 space-y-3" aria-label="Notes">
        {shown.map((note) => (
          <li key={note.id}>
            <button
              type="button"
              data-press="none"
              onClick={() => setSheet({ kind: "edit", note })}
              className="block w-full rounded-xl border border-rule bg-surface p-4 text-left hover:bg-canvas"
            >
              <span className="block truncate text-lg font-medium">
                {note.pinned && <span className="text-ink-soft">Pinned &middot; </span>}
                {noteTitle(note)}
              </span>
              {note.title && note.body && <span className="mt-1 line-clamp-2 block whitespace-pre-line text-base text-ink-soft">{note.body}</span>}
            </button>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={() => setSheet({ kind: "add" })}
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-5 z-20 flex h-14 items-center gap-2 rounded-full bg-primary px-6 text-lg font-semibold text-on-primary shadow-xl hover:bg-primary-hover lg:bottom-8 lg:right-8"
      >
        <PlusIcon />
        Add note
      </button>
      {sheet?.kind === "add" && <NoteSheet onClose={() => setSheet(null)} />}
      {sheet?.kind === "edit" && <NoteSheet key={sheet.note.id} note={sheet.note} onClose={() => setSheet(null)} />}
    </>
  );
}
