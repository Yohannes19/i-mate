import { db as defaultDb, newId, type Note, type PersonalOSDB } from "@/core/db";

export const TITLE_MAX = 80;
export const BODY_MAX = 10_000;

export interface NoteInput {
  title: string;
  body: string;
  pinned: boolean;
}

/** A note needs a title or some text; either alone is fine. */
export function validateNote(input: NoteInput): NoteInput {
  const title = input.title.trim().replace(/\s+/g, " ");
  const body = input.body.replace(/\r\n/g, "\n").trim();
  if (!title && !body) throw new Error("Write a title or some text.");
  if (title.length > TITLE_MAX) throw new Error(`Keep the title under ${TITLE_MAX} characters.`);
  if (body.length > BODY_MAX) throw new Error(`Keep the note under ${BODY_MAX} characters.`);
  return { title, body, pinned: Boolean(input.pinned) };
}

export async function addNote(input: NoteInput, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<Note> {
  const note: Note = { id: newId(), ...validateNote(input), createdAt: now, updatedAt: now };
  await d.notes.add(note);
  return note;
}

export async function updateNote(id: string, input: NoteInput, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<void> {
  const clean = validateNote(input);
  if (!(await d.notes.update(id, { ...clean, updatedAt: now }))) throw new Error("That note no longer exists.");
}

export async function setPinned(id: string, pinned: boolean, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.notes.update(id, { pinned }); // pinning isn't an edit: it keeps the "edited" time
}

export async function deleteNote(id: string, d: PersonalOSDB = defaultDb): Promise<Note | undefined> {
  const existing = await d.notes.get(id);
  if (existing) await d.notes.delete(id);
  return existing;
}

export async function restoreNote(note: Note, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.notes.put(note);
}

export const listNotes = (d: PersonalOSDB = defaultDb) => d.notes.toArray();

/** Pinned first, then most recently edited. Filters by every word typed (title or text). */
export function arrangeNotes(notes: readonly Note[], query: string): Note[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = notes.filter((n) => {
    const hay = `${n.title}\n${n.body}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return hits.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}

export const noteTitle = (n: Pick<Note, "title" | "body">) => n.title || n.body.split("\n")[0].slice(0, 60);
