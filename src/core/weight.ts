/** Weights are whole grams, for the same reason money is whole cents: 62.5 kg is
 * 62500 g, stored exactly, never as a float that drifts when you add plates. */

/** "62.5", "62,5" or "62" (kg) -> grams, or null. 0 is allowed (bodyweight work). */
export function parseKgToGrams(input: string): number | null {
  const text = input.replace(/[\s ]|kg$/gi, "").replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const grams = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return Number.isSafeInteger(grams) && grams <= 1_000_000 ? grams : null;
}

/** 62500 -> "62.5". No trailing zeros, so 60000 -> "60". */
export function formatKg(grams: number): string {
  const kg = grams / 1000;
  return Number.isInteger(kg) ? String(kg) : String(Number(kg.toFixed(3)));
}

/** An ESTIMATE shown to the nearest 0.1 kg: 79167 g -> "79.2". The formula is a
 * rough guide, so printing every gram would claim precision it doesn't have. */
export function formatEstimateKg(grams: number): string {
  return formatKg(Math.round(grams / 100) * 100);
}

/** Estimated one-rep max (Epley): weight * (1 + reps / 30). For comparing sets
 * with different reps. Returns grams, rounded to a whole gram. */
export function estimateOneRepMaxGrams(weightGrams: number, reps: number): number {
  if (reps <= 0) return 0;
  if (reps === 1) return weightGrams;
  return Math.round(weightGrams * (1 + reps / 30));
}
