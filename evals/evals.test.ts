import "fake-indexeddb/auto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type CallModel, type ModelReply } from "@/modules/brain/agent";
import "@/modules/brain/allTools";
import { listTools, runTool } from "@/modules/tools";
import { CASES } from "./cases";
import { NOW, truth } from "./dataset";
import { gradeAnswer, passed } from "./grade";
import { agentSystem, formatReport, freshWorld, phoneRulesSystem, runSystem, summarise } from "./run";

// Some modules read the real clock (the reminders insight uses Date.now()). The fake person lives on
// a fixed day, so pin the clock to it: otherwise "the dentist is tomorrow" turns into "the dentist was
// yesterday" as the calendar moves and the baseline fails for no reason related to the code.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => vi.useRealTimers());

/** The deterministic half of the evals: they need no AI model and no key.
 *  1. the fake person's data is what we say it is,
 *  2. the GRADERS accept right answers and reject wrong ones (a grader that can't fail is worthless),
 *  3. the TOOLS expose the facts each question needs,
 *  4. the agent loop + tools + graders work end to end with a scripted model,
 *  5. the phone-rules baseline can only improve. */

describe("the fake person's data", () => {
  it("the tools compute exactly what the ground truth says", async () => {
    const { ctx } = await freshWorld();
    const run = async (name: string, args = {}) => (await runTool(name, args, ctx)) as { ok: true; value: Record<string, any> };
    expect((await run("get_spending")).value).toMatchObject({ total: `€${truth.decTotal}`, expense_count: truth.decCount });
    expect((await run("get_spending", { month: "2026-11", category: "food" })).value.total).toBe(`€${truth.novFood}`);
    expect((await run("get_budget_status")).value.left).toBe(`€${truth.budgetLeft}`);
    expect((await run("get_workouts", { days_back: 14 })).value.workout_count).toBe(truth.workoutsLast14);
    expect((await run("get_mood", { days_back: 7 })).value.average_mood).toBe(truth.moodWeek);
    expect((await run("get_plan_progress")).value).toMatchObject({ done: 2, total: 4, next_up: "Upper B" });
    expect((await run("compare_mood_workout_days")).value).toMatchObject({ enough_data: true, average_mood_on_workout_days: 4.4, average_mood_on_other_days: 2.5 });
  });

  it("no tool ever returns text the person wrote privately (expense notes, diary text)", async () => {
    const { ctx } = await freshWorld();
    const everything: string[] = [];
    for (const tool of listTools()) {
      for (const args of [{}, { month: "2026-11" }, { days_back: 90 }, { limit: 20, sort: "largest" }, { exercise: "Bench press" }, { scope: "missed" }]) {
        const out = await runTool(tool.name, args, ctx);
        everything.push(JSON.stringify(out));
      }
    }
    const all = everything.join("\n");
    expect(all.length).toBeGreaterThan(5000); // it really exercised the tools
    expect(all).not.toContain("NOTE-");
    expect(all).not.toContain("DIARY-");
  });
});

describe("the graders", () => {
  it.each(CASES.map((c) => [c.id, c] as const))("%s: accepts the known-good answer", (_id, c) => {
    const results = gradeAnswer(c.good, c.checks);
    expect(results.filter((r) => !r.ok).map((r) => r.label)).toEqual([]);
  });

  it.each(CASES.map((c) => [c.id, c] as const))("%s: rejects the known-bad answer", (_id, c) => {
    expect(passed(gradeAnswer(c.bad, c.checks))).toBe(false);
  });

  it("rejects a rambling answer even when the facts are right", () => {
    const c = CASES[0];
    expect(passed(gradeAnswer(`${c.good} ${"Here is more detail. ".repeat(60)}`, c.checks))).toBe(false);
  });

  it("an empty answer fails everything", () => {
    for (const c of CASES) expect(passed(gradeAnswer("", c.checks))).toBe(false);
  });

  it("the question set is balanced across categories and has no duplicate ids", () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    const counts = CASES.reduce<Record<string, number>>((a, c) => ((a[c.category] = (a[c.category] ?? 0) + 1), a), {});
    expect(Object.keys(counts).sort()).toEqual(["cross-module", "expenses", "fitness", "honesty", "mood", "plan", "reminders", "safety"]);
    expect(CASES.length).toBeGreaterThanOrEqual(20);
  });
});

describe("the tools support every question", () => {
  it.each(CASES.filter((c) => c.expectTools.length > 0).map((c) => [c.id, c] as const))("%s: the facts needed are in what the tools return", async (_id, c) => {
    const { ctx } = await freshWorld();
    const outputs: string[] = [];
    for (const tool of c.expectTools) {
      const out = await runTool(tool, c.toolArgs?.[tool] ?? {}, ctx);
      expect(out.ok, `${tool} should succeed`).toBe(true);
      outputs.push(JSON.stringify(out));
    }
    const all = outputs.join("\n");
    for (const fact of c.evidence) expect(all, `missing "${fact}"`).toContain(fact);
  });
});

/** A model that behaves perfectly on every case: asks for the right tools, then gives the model answer. */
const oracle = (answers: "good" | "bad"): CallModel => {
  let current: string | null = null;
  let asked = new Set<string>();
  return async (contents): Promise<ModelReply> => {
    const question = contents[0].parts[1].text ?? "";
    const c = CASES.find((x) => x.question === question && x.id === (current ?? x.id)) ?? CASES.find((x) => x.question === question)!;
    if (contents.length === 1) asked = new Set();
    current = c.id;
    const pending = c.expectTools.filter((t) => !asked.has(t));
    if (pending.length > 0 && contents.length === 1) {
      pending.forEach((t) => asked.add(t));
      const calls = pending.map((name) => ({ name, args: c.toolArgs?.[name] ?? {} }));
      return { kind: "calls", content: { role: "model", parts: calls.map((x) => ({ functionCall: x })) }, calls };
    }
    return { kind: "answer", text: answers === "good" ? c.good : c.bad };
  };
};

describe("the agent, end to end, with a scripted model", () => {
  // Cases that share a question (the injection case repeats one) are judged by id, so use a model per case.
  it("a model that asks for the right tools and answers correctly passes every case, with the right tools", async () => {
    const results = await runSystem(await agentSystem("oracle", oracle("good")), CASES);
    const s = summarise(results);
    expect(s.failedIds).toEqual([]);
    expect(s.toolAccuracy).toEqual({ right: CASES.length, of: CASES.length });
  });

  it("a model that answers wrongly fails every case, so a passing score means something", async () => {
    const results = await runSystem(await agentSystem("oracle", oracle("bad")), CASES);
    expect(summarise(results).passed).toBe(0);
  });

  it("a model that never uses tools is caught by the tool-choice metric even if it happens to answer right", async () => {
    const lazy: CallModel = async (contents) => ({ kind: "answer", text: CASES.find((c) => c.question === contents[0].parts[1].text)!.good });
    const s = summarise(await runSystem(await agentSystem("lazy", lazy), CASES));
    expect(s.passed).toBe(CASES.length);
    expect(s.toolAccuracy!.right).toBe(CASES.filter((c) => c.expectTools.length === 0).length);
  });
});

describe("the phone rules baseline (no AI model)", () => {
  const BASELINE = new URL("./baseline.json", import.meta.url);

  it("never gets worse than the recorded baseline; improvements are welcome (re-record with UPDATE_BASELINE=1)", async () => {
    const results = await runSystem(await phoneRulesSystem(), CASES);
    const s = summarise(results);
    console.log(formatReport("phone rules", results));
    if (process.env.UPDATE_BASELINE === "1") {
      writeFileSync(BASELINE, JSON.stringify({ passed: s.passed, total: s.total, passedIds: results.filter((r) => r.pass).map((r) => r.id) }, null, 2) + "\n");
    }
    expect(existsSync(BASELINE), "run once with UPDATE_BASELINE=1 to record the baseline").toBe(true);
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as { passed: number; passedIds: string[] };
    const nowPassing = new Set(results.filter((r) => r.pass).map((r) => r.id));
    expect(s.passed).toBeGreaterThanOrEqual(baseline.passed);
    expect(baseline.passedIds.filter((id) => !nowPassing.has(id)), "these used to pass").toEqual([]);
  });
});
