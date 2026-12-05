import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type Note, type PersonalOSDB } from "@/core/db";
import { addNote, arrangeNotes, deleteNote, noteTitle, restoreNote, setPinned, updateNote, validateNote } from "./repo";

let db: PersonalOSDB;
beforeEach(() => {
  db = createDatabase(`test-${Math.random()}`);
});
const n = (id: string, over: Partial<Note> = {}): Note => ({ id, title: id, body: "", pinned: false, createdAt: 1, updatedAt: 1, ...over });

describe("validation", () => {
  it("accepts a title alone or text alone, and tidies both", () => {
    expect(validateNote({ title: "  Ideas  ", body: "", pinned: false })).toEqual({ title: "Ideas", body: "", pinned: false });
    expect(validateNote({ title: "", body: " a\r\nb ", pinned: true })).toEqual({ title: "", body: "a\nb", pinned: true });
  });
  it.each([
    ["nothing at all", { title: " ", body: " ", pinned: false }, /title or some text/],
    ["a long title", { title: "x".repeat(81), body: "", pinned: false }, /under 80/],
    ["a huge note", { title: "t", body: "x".repeat(10_001), pinned: false }, /under 10000/],
  ])("rejects %s", (_n, input, message) => {
    expect(() => validateNote(input)).toThrow(message);
  });
});

describe("saving", () => {
  it("edits bump the edited time; pinning doesn't", async () => {
    const note = await addNote({ title: "A", body: "x", pinned: false }, 10, db);
    await setPinned(note.id, true, db);
    expect(await db.notes.get(note.id)).toMatchObject({ pinned: true, updatedAt: 10 });
    await updateNote(note.id, { title: "B", body: "y", pinned: true }, 20, db);
    expect(await db.notes.get(note.id)).toMatchObject({ title: "B", updatedAt: 20, createdAt: 10 });
    await expect(updateNote("nope", { title: "x", body: "", pinned: false }, 1, db)).rejects.toThrow(/no longer/);
  });
  it("delete returns the note so Undo can restore it exactly", async () => {
    const note = await addNote({ title: "A", body: "x", pinned: false }, 10, db);
    const gone = await deleteNote(note.id, db);
    await restoreNote(gone!, db);
    expect(await db.notes.get(note.id)).toEqual(note);
    expect(await deleteNote("nope", db)).toBeUndefined();
  });
});

describe("arranging", () => {
  const notes = [n("old", { body: "buy oat milk", updatedAt: 1 }), n("new", { body: "call dentist", updatedAt: 5 }), n("pin", { pinned: true, updatedAt: 0 })];
  it("puts pinned first, then newest", () => {
    expect(arrangeNotes(notes, "").map((x) => x.id)).toEqual(["pin", "new", "old"]);
  });
  it("searches every word, in title or text, ignoring case", () => {
    expect(arrangeNotes(notes, "MILK").map((x) => x.id)).toEqual(["old"]);
    expect(arrangeNotes(notes, "oat milk").map((x) => x.id)).toEqual(["old"]);
    expect(arrangeNotes(notes, "oat dentist")).toEqual([]);
    expect(arrangeNotes(notes, "  ")).toHaveLength(3);
  });
  it("names an untitled note by its first line", () => {
    expect(noteTitle({ title: "", body: "first line\nsecond" })).toBe("first line");
    expect(noteTitle({ title: "T", body: "x" })).toBe("T");
  });
});
