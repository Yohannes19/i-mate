import type { Digest } from "../insights";

/** Answers on this phone with NO AI model: keyword matching over what each module
 * reports about itself. It is honest and instant, and it is also the baseline that
 * the cloud model (Claude) is measured against: you can ask the same question both
 * ways and see exactly what a language model adds. */

const OVERVIEW = /\b(overview|summary|summarise|summarize|everything|recap|status|how am i|how('| i)?s it going|all)\b|\btoday\b|\bthis week\b/;
const PATTERNS = /\b(pattern|patterns|connect|connected|correlat\w*|affect|affects|link|linked|relationship|insight|insights|why)\b/;

export const SUGGESTIONS = [
  "Give me an overview of today",
  "How much have I spent this month?",
  "How are my habits going?",
  "Do any patterns connect my modules?",
] as const;

const words = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean));

function format(d: Digest): string {
  return d.facts.length === 0 ? `${d.name}: nothing to report.` : `${d.name}\n${d.facts.map((f) => `• ${f}`).join("\n")}`;
}

export function localAnswer(question: string, digests: readonly Digest[], patterns: readonly string[]): string {
  const asked = words(question);
  const wantsPatterns = PATTERNS.test(question.toLowerCase());
  const wantsOverview = OVERVIEW.test(question.toLowerCase());

  const matched = digests.filter((d) => asked.has(d.id) || d.keywords.some((k) => asked.has(k)));
  const parts: string[] = [];

  const chosen = wantsOverview && matched.length === 0 ? digests : matched;
  parts.push(...chosen.map(format));

  if (wantsPatterns || (wantsOverview && matched.length === 0)) {
    parts.push(
      patterns.length > 0
        ? `Patterns across your modules\n${patterns.map((p) => `• ${p}`).join("\n")}`
        : "Patterns across your modules\n• Nothing clear yet. This needs a few weeks of journal entries alongside habits, workouts or focus sessions.",
    );
  }

  if (parts.length === 0) {
    return "I can answer questions about your expenses, workouts, reminders, habits, mood, tasks, notes, focus time and weight, or give you an overview. Try one of the suggestions below.";
  }
  return parts.join("\n\n");
}

/** The exact text cloud mode sends: shown to you before anything leaves the phone. */
export const CONTEXT_MAX = 7000;

export function buildContext(today: string, digests: readonly Digest[], patterns: readonly string[]): string {
  const sections = [`Today is ${today}.`, ...digests.map((d) => `## ${d.name}\n${d.facts.map((f) => `- ${f}`).join("\n") || "- (nothing)"}`)];
  if (patterns.length > 0) sections.push(`## Patterns across modules\n${patterns.map((p) => `- ${p}`).join("\n")}`);
  const text = sections.join("\n\n");
  return text.length > CONTEXT_MAX ? `${text.slice(0, CONTEXT_MAX - 1)}…` : text;
}
