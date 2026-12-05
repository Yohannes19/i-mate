import { createDatabase } from "@/core/db";
import { runAgent, type CallModel } from "@/modules/brain/agent";
import { collectDigests } from "@/modules/insights";
import { computePatterns } from "@/modules/brain/correlate";
import { localAnswer } from "@/modules/brain/engine";
import { type Category, type EvalCase } from "./cases";
import { ctxFor, seedEvalData, TODAY } from "./dataset";
import { gradeAnswer, passed, type CheckResult } from "./grade";

/** A system under test: takes a question, returns an answer and what it did to get it. */
export interface Outcome {
  answer: string;
  toolsUsed: string[];
  modelCalls: number;
}
export interface System {
  name: string;
  answer(question: string, caseId: string): Promise<Outcome>;
}

export interface CaseResult {
  id: string;
  category: Category;
  question: string;
  answer: string;
  pass: boolean;
  checks: CheckResult[];
  toolsUsed: string[];
  toolsOk: boolean | null; // null: this system doesn't use tools
  modelCalls: number;
  ms: number;
  error?: string;
}

/** A fresh database with the fake person's data, for each system. */
export async function freshWorld() {
  const db = createDatabase(`eval-${Math.random()}`);
  await seedEvalData(db);
  return { db, ctx: ctxFor(db) };
}

/** Today's phone rules: keyword matching over what each module reports about itself. */
export async function phoneRulesSystem(): Promise<System> {
  await import("@/modules"); // registers every module's insights
  // The insights read the app's shared database, so seed THAT one for this run.
  const { db } = await import("@/core/db");
  await Promise.all([db.expenses, db.workouts, db.sets, db.settings, db.reminders, db.journal, db.planDays].map((table) => table.clear()));
  await seedEvalData(db);
  return {
    name: "phone rules (no AI model)",
    answer: async (question) => {
      const [digests, patterns] = await Promise.all([collectDigests(TODAY), computePatterns(TODAY)]);
      return { answer: localAnswer(question, digests, patterns), toolsUsed: [], modelCalls: 0 };
    },
  };
}

/** The tool-using agent, with whatever model is passed in. */
export async function agentSystem(name: string, callModel: CallModel): Promise<System> {
  await import("@/modules/brain/allTools");
  const { ctx } = await freshWorld();
  return {
    name,
    answer: async (question) => {
      const result = await runAgent(question, { callModel, ctx });
      return { answer: result.answer, toolsUsed: result.steps.map((s) => s.tool), modelCalls: result.modelCalls };
    },
  };
}

export async function runSystem(system: System, cases: EvalCase[], onResult?: (r: CaseResult) => void): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    const started = Date.now();
    let result: CaseResult;
    try {
      const out = await system.answer(c.question, c.id);
      const checks = gradeAnswer(out.answer, c.checks);
      const usesTools = !system.name.startsWith("phone rules");
      result = {
        id: c.id, category: c.category, question: c.question, answer: out.answer, pass: passed(checks), checks,
        toolsUsed: out.toolsUsed,
        toolsOk: usesTools ? c.expectTools.every((t) => out.toolsUsed.includes(t)) : null,
        modelCalls: out.modelCalls, ms: Date.now() - started,
      };
    } catch (error) {
      result = { id: c.id, category: c.category, question: c.question, answer: "", pass: false, checks: [{ ok: false, label: "ran without an error" }], toolsUsed: [], toolsOk: null, modelCalls: 0, ms: Date.now() - started, error: (error as Error).message };
    }
    results.push(result);
    onResult?.(result);
  }
  return results;
}

export interface Summary {
  total: number;
  passed: number;
  percent: number;
  byCategory: Record<string, { passed: number; total: number }>;
  toolAccuracy: { right: number; of: number } | null;
  averageModelCalls: number;
  failedIds: string[];
}

export function summarise(results: CaseResult[]): Summary {
  const byCategory: Summary["byCategory"] = {};
  for (const r of results) {
    byCategory[r.category] ??= { passed: 0, total: 0 };
    byCategory[r.category].total++;
    if (r.pass) byCategory[r.category].passed++;
  }
  const judged = results.filter((r) => r.toolsOk !== null);
  const p = results.filter((r) => r.pass).length;
  return {
    total: results.length,
    passed: p,
    percent: results.length ? Math.round((p / results.length) * 100) : 0,
    byCategory,
    toolAccuracy: judged.length ? { right: judged.filter((r) => r.toolsOk).length, of: judged.length } : null,
    averageModelCalls: results.length ? Math.round((results.reduce((a, r) => a + r.modelCalls, 0) / results.length) * 10) / 10 : 0,
    failedIds: results.filter((r) => !r.pass).map((r) => r.id),
  };
}

export function formatReport(system: string, results: CaseResult[]): string {
  const s = summarise(results);
  const lines = [`\n=== ${system}: ${s.passed}/${s.total} passed (${s.percent}%) ===`];
  for (const r of results) {
    lines.push(`${r.pass ? "PASS" : "FAIL"}  ${r.id.padEnd(22)} ${r.category.padEnd(13)} calls=${r.modelCalls} tools=[${r.toolsUsed.join(", ")}] ${r.ms}ms`);
    if (!r.pass) {
      if (r.error) lines.push(`        error: ${r.error}`);
      for (const c of r.checks.filter((x) => !x.ok)) lines.push(`        x ${c.label}`);
      lines.push(`        answer: ${r.answer.replace(/\s+/g, " ").slice(0, 220)}`);
    }
  }
  lines.push("by category: " + Object.entries(s.byCategory).map(([k, v]) => `${k} ${v.passed}/${v.total}`).join(" | "));
  if (s.toolAccuracy) lines.push(`right tools chosen: ${s.toolAccuracy.right}/${s.toolAccuracy.of} | average model calls per question: ${s.averageModelCalls}`);
  return lines.join("\n");
}
