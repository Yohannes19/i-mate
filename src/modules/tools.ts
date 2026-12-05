import { monthKey, type ISODate } from "@/core/dates";
import type { PersonalOSDB } from "@/core/db";

/** Tools the Brain's AI can call to look things up. Like insights and links, this is a
 * registry: each module registers the tools for its own data, and the Brain only sees the list.
 *
 * Rules for every tool:
 * - READ-ONLY. The AI can look, never change anything: a wrong guess can't hurt your data.
 * - Arguments come from a language model, so they are CHECKED here, never trusted.
 * - Results are small and contain only what the question needs. Free text the person wrote
 *   (expense notes, journal entries) is never returned.
 * - Money comes back both as exact cents and as a formatted string, so the model never has to
 *   do arithmetic on it. */

export interface ToolContext {
  today: ISODate;
  now: number;
  db: PersonalOSDB;
}

export type ToolArgs = Record<string, unknown>;

export interface Tool {
  name: string;
  /** Written for the model: what this returns and when to use it. */
  description: string;
  /** JSON-schema-style description of the arguments. */
  parameters: Record<string, unknown>;
  run: (args: ToolArgs, ctx: ToolContext) => Promise<Record<string, unknown>>;
}

/** A message the model can read and act on (for example "month must look like 2026-12"). */
export class ToolError extends Error {}

const registry = new Map<string, Tool>();

export function registerTool(tool: Tool): void {
  registry.set(tool.name, tool);
}

export function listTools(): Tool[] {
  return [...registry.values()];
}

/** What is told to the model about each tool (not the code). */
export function declarations() {
  return listTools().map(({ name, description, parameters }) => ({ name, description, parameters }));
}

const MAX_RESULT_CHARS = 5000;

export type ToolOutcome = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

/** Run a tool the model asked for. Never throws: a mistake comes back as an error the model can read. */
export async function runTool(name: string, args: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const tool = registry.get(name);
  if (!tool) return { ok: false, error: `There is no tool called "${name}". Available tools: ${[...registry.keys()].join(", ")}.` };
  const clean: ToolArgs = typeof args === "object" && args !== null && !Array.isArray(args) ? (args as ToolArgs) : {};
  try {
    const value = await tool.run(clean, ctx);
    if (JSON.stringify(value).length > MAX_RESULT_CHARS) {
      return { ok: false, error: "That result is too large. Ask for a shorter period or fewer items." };
    }
    return { ok: true, value };
  } catch (error) {
    if (error instanceof ToolError) return { ok: false, error: error.message };
    return { ok: false, error: "That lookup failed." }; // details stay out of what the model (and the server) sees
  }
}

// --- Reading arguments -------------------------------------------------------------

export function readMonth(value: unknown, today: ISODate): string {
  if (value === undefined || value === null || value === "") return monthKey(today);
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new ToolError('month must look like "2026-12".');
  return value;
}

/** A whole number, clamped into range. Models often send 7.0 or a numeric string. */
export function readInt(value: unknown, name: string, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new ToolError(`${name} must be a number.`);
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function readEnum<T extends string>(value: unknown, name: string, allowed: readonly T[], fallback: T): T {
  if (value === undefined || value === null || value === "") return fallback;
  const match = allowed.find((a) => typeof value === "string" && a === value.toLowerCase());
  if (!match) throw new ToolError(`${name} must be one of: ${allowed.join(", ")}.`);
  return match;
}

export function readOptionalEnum<T extends string>(value: unknown, name: string, allowed: readonly T[]): T | undefined {
  return value === undefined || value === null || value === "" ? undefined : readEnum(value, name, allowed, allowed[0]);
}

export function readText(value: unknown, name: string, max = 60): string {
  if (typeof value !== "string" || !value.trim()) throw new ToolError(`${name} is required.`);
  return value.trim().slice(0, max);
}

export const kg = (grams: number) => Math.round(grams / 100) / 10;
