import { useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import type { Note } from "@/core/db";
import { addNote, BODY_MAX, deleteNote, restoreNote, TITLE_MAX, updateNote } from "./repo";

const FIELD = "mt-1.5 block w-full rounded-lg border border-control bg-surface px-4 text-lg";

export function NoteSheet({ note, onClose }: { note?: Note; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (note) await updateNote(note.id, { title, body, pinned });
      else await addNote({ title, body, pinned });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    if (!note) return;
    const removed = await deleteNote(note.id);
    onClose();
    if (removed) toast({ message: `Deleted "${removed.title || "note"}"`, actionLabel: "Undo", onAction: () => restoreNote(removed) });
  }

  return (
    <Sheet title={note ? "Edit note" : "New note"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor="note-title" className="text-base font-medium">
            Title <span className="font-normal text-ink-soft">(optional)</span>
          </label>
          <input id="note-title" autoComplete="off" maxLength={TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} className={`${FIELD} h-14`} />
        </div>
        <div>
          <label htmlFor="note-body" className="text-base font-medium">
            Note
          </label>
          <textarea
            id="note-body"
            autoFocus
            rows={8}
            maxLength={BODY_MAX}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className={`${FIELD} py-3 leading-relaxed`}
          />
        </div>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-base">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-6 w-6" />
          Pin to the top
        </label>
        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <div className="flex gap-3">
          {note && (
            <button type="button" onClick={() => void remove()} className="h-14 rounded-lg border border-accent px-5 text-base font-semibold text-accent">
              Delete
            </button>
          )}
          <button type="submit" className="h-14 flex-1 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
            {note ? "Save changes" : "Save note"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
