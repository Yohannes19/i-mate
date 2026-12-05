import { isISODate, type ISODate } from "@/core/dates";
import { db as defaultDb, type PersonalOSDB, type WeightEntry } from "@/core/db";
import { parseKgToGrams } from "@/core/weight";

export const MIN_GRAMS = 20_000; // 20 kg
export const MAX_GRAMS = 400_000; // 400 kg

/** Turn what was typed into grams, or explain what is wrong. */
export function validateWeight(typed: string): number {
  const grams = parseKgToGrams(typed);
  if (grams === null) throw new Error("Enter your weight like 78.4");
  if (grams < MIN_GRAMS || grams > MAX_GRAMS) throw new Error("Enter a weight between 20 and 400 kg.");
  return grams;
}

/** One weight per day; saving a day that has one replaces it. */
export async function saveWeight(
  date: ISODate,
  typed: string,
  today: ISODate,
  now = Date.now(),
  d: PersonalOSDB = defaultDb,
): Promise<WeightEntry> {
  if (!isISODate(date)) throw new Error("That isn't a valid date.");
  if (date > today) throw new Error("You can't weigh in on a day that hasn't happened yet.");
  const entry: WeightEntry = { date, grams: validateWeight(typed), updatedAt: now };
  await d.weights.put(entry);
  return entry;
}

export async function deleteWeight(date: ISODate, d: PersonalOSDB = defaultDb): Promise<WeightEntry | undefined> {
  const existing = await d.weights.get(date);
  if (existing) await d.weights.delete(date);
  return existing;
}

export async function restoreWeight(entry: WeightEntry, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.weights.put(entry);
}

/** Newest first. */
export async function listWeights(d: PersonalOSDB = defaultDb): Promise<WeightEntry[]> {
  return (await d.weights.toArray()).sort((a, b) => (a.date < b.date ? 1 : -1));
}
