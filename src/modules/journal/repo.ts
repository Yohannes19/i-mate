import { db as defaultDb, type JournalEntry, type Mood, type PersonalOSDB } from "@/core/db";
import { isISODate, type ISODate } from "@/core/dates";

export const TEXT_MAX = 5000;

export const MOODS: readonly { value: Mood; word: string }[] = [
  { value: 1, word: "Rough" },
  { value: 2, word: "Low" },
  { value: 3, word: "Okay" },
  { value: 4, word: "Good" },
  { value: 5, word: "Great" },
];
export const moodWord = (m: number) => MOODS.find((x) => x.value === m)?.word ?? "";

export interface EntryInput {
  date: ISODate;
  mood: number | null;
  text: string;
}

export function validateEntry(input: EntryInput, today: ISODate): JournalEntry & { updatedAt: number } {
  if (!isISODate(input.date)) throw new Error("That isn't a valid date.");
  if (input.date > today) throw new Error("You can't write about a day that hasn't happened yet.");
  if (input.mood === null || !Number.isInteger(input.mood) || input.mood < 1 || input.mood > 5) {
    throw new Error("Choose how the day was.");
  }
  const text = input.text.replace(/\r\n/g, "\n").trim();
  if (text.length > TEXT_MAX) throw new Error(`Keep it under ${TEXT_MAX} characters.`);
  return { date: input.date, mood: input.mood as Mood, text, updatedAt: 0 };
}

/** One entry per day: saving a day that already has one replaces it. */
export async function saveEntry(
  input: EntryInput,
  today: ISODate,
  now = Date.now(),
  d: PersonalOSDB = defaultDb,
): Promise<JournalEntry> {
  const entry = { ...validateEntry(input, today), updatedAt: now };
  await d.journal.put(entry);
  return entry;
}

export async function deleteEntry(date: ISODate, d: PersonalOSDB = defaultDb): Promise<JournalEntry | undefined> {
  const existing = await d.journal.get(date);
  if (existing) await d.journal.delete(date);
  return existing;
}

export async function restoreEntry(entry: JournalEntry, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.journal.put(entry);
}

/** Newest day first. */
export async function listEntries(d: PersonalOSDB = defaultDb): Promise<JournalEntry[]> {
  return (await d.journal.toArray()).sort((a, b) => (a.date < b.date ? 1 : -1));
}
