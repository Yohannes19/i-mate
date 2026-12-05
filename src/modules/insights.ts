import type { ISODate } from "@/core/dates";

/** How the AI brain learns what is in each module, without importing any of them.
 *
 * A module registers a small function that describes itself in plain sentences
 * ("3 of 5 habits done today"). The Brain asks every registered module and gets a
 * digest. Modules know nothing about the Brain, and the Brain knows nothing about
 * how a module stores its data: the only thing they share is this shape. */

export interface Insight {
  /** Module id, e.g. "expenses". */
  id: string;
  /** Display name, e.g. "Expenses". */
  name: string;
  /** Words that mean a question is about this module ("spend", "money", "paid"). */
  keywords: readonly string[];
  /** Plain sentences about the module's data right now. */
  facts: (today: ISODate) => Promise<string[]>;
}

const registry = new Map<string, Insight>();

export function registerInsight(insight: Insight): void {
  registry.set(insight.id, insight);
}

export interface Digest {
  id: string;
  name: string;
  keywords: readonly string[];
  facts: string[];
}

/** Ask every module about itself. One module failing never hides the others. */
export async function collectDigests(today: ISODate): Promise<Digest[]> {
  const out: Digest[] = [];
  for (const insight of registry.values()) {
    try {
      const facts = await insight.facts(today);
      out.push({ id: insight.id, name: insight.name, keywords: insight.keywords, facts });
    } catch {
      out.push({ id: insight.id, name: insight.name, keywords: insight.keywords, facts: [] });
    }
  }
  return out;
}
