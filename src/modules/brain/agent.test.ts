import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "@/core/db";
import type { ToolContext } from "../tools";
import { FALLBACK_ANSWER, MAX_ROUNDS, opening, runAgent, type CallModel, type Content, type ModelReply } from "./agent";
import "./allTools";

const TODAY = "2026-12-05";
let ctx: ToolContext;
beforeEach(async () => {
  const db = createDatabase(`test-${Math.random()}`);
  await db.expenses.add({ id: "e1", amountCents: 1250, category: "food", note: "SECRET", date: "2026-12-03", createdAt: 1 });
  ctx = { today: TODAY, now: Date.now(), db };
});

const calls = (...c: { name: string; args?: Record<string, unknown> }[]): ModelReply => ({
  kind: "calls",
  content: { role: "model", parts: c.map((x) => ({ functionCall: { name: x.name, args: x.args ?? {} }, thoughtSignature: `sig-${x.name}` })) },
  calls: c.map((x) => ({ name: x.name, args: x.args ?? {} })),
});
const say = (text: string): ModelReply => ({ kind: "answer", text });

/** A model that follows a script, and records every conversation it was shown. */
function scripted(...replies: ModelReply[]) {
  const queue = [...replies];
  const seen: { contents: Content[]; allowTools: boolean }[] = [];
  const callModel: CallModel = vi.fn(async (contents, allowTools) => {
    seen.push({ contents: structuredClone(contents), allowTools });
    return queue.shift() ?? say("(script ended)");
  });
  return { callModel, seen };
}

describe("the first message", () => {
  it("tells the model today's date and weekday (it has no clock), then the question", () => {
    expect(opening("How much?", TODAY)).toEqual({ role: "user", parts: [{ text: "Today is Saturday 2026-12-05." }, { text: "How much?" }] });
  });
});

describe("answering straight away", () => {
  it("a question that needs no lookup is one model call and no steps", async () => {
    const m = scripted(say("Hello!"));
    expect(await runAgent("hi", { callModel: m.callModel, ctx })).toEqual({ answer: "Hello!", steps: [], modelCalls: 1, hitLimit: false });
    expect(m.seen[0].allowTools).toBe(true);
  });
});

describe("looking things up", () => {
  it("runs the tool ON THE PHONE and sends back its result, then the model answers", async () => {
    const m = scripted(calls({ name: "get_spending", args: { month: "2026-12" } }), say("You spent €12.50 in December."));
    const r = await runAgent("How much did I spend?", { callModel: m.callModel, ctx });
    expect(r.answer).toBe("You spent €12.50 in December.");
    expect(r.modelCalls).toBe(2);
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]).toMatchObject({ tool: "get_spending", ok: true });
    expect(r.steps[0].value).toMatchObject({ total: "€12.50", total_cents: 1250 });
    // What went back to the model: its own turn untouched, then the result of the lookup.
    const second = m.seen[1].contents;
    expect(second).toHaveLength(3);
    expect(second[1]).toEqual({ role: "model", parts: [{ functionCall: { name: "get_spending", args: { month: "2026-12" } }, thoughtSignature: "sig-get_spending" }] });
    expect(second[2].role).toBe("user");
    expect(second[2].parts[0].functionResponse?.name).toBe("get_spending");
    expect(JSON.stringify(second[2])).toContain("€12.50");
    expect(JSON.stringify(second)).not.toContain("SECRET"); // the note never leaves
  });

  it("answers several requests in one turn, in the same order", async () => {
    const m = scripted(calls({ name: "get_spending" }, { name: "get_budget_status" }), say("done"));
    const r = await runAgent("q", { callModel: m.callModel, ctx });
    expect(r.steps.map((s) => s.tool)).toEqual(["get_spending", "get_budget_status"]);
    expect(m.seen[1].contents[2].parts.map((p) => p.functionResponse?.name)).toEqual(["get_spending", "get_budget_status"]);
  });

  it("can look up one thing, think, and look up another", async () => {
    const m = scripted(calls({ name: "get_spending" }), calls({ name: "list_expenses", args: { sort: "largest" } }), say("The biggest was €12.50."));
    const r = await runAgent("q", { callModel: m.callModel, ctx });
    expect(r.modelCalls).toBe(3);
    expect(r.steps.map((s) => s.tool)).toEqual(["get_spending", "list_expenses"]);
    expect(m.seen[2].contents).toHaveLength(5); // question, call, result, call, result
  });
});

describe("when the model makes a mistake", () => {
  it("a made-up tool becomes an error the model can read, and it recovers", async () => {
    const m = scripted(calls({ name: "delete_all_data" }), calls({ name: "get_spending" }), say("€12.50."));
    const r = await runAgent("q", { callModel: m.callModel, ctx });
    expect(r.steps[0]).toMatchObject({ tool: "delete_all_data", ok: false });
    expect(r.steps[0].error).toContain("no tool called");
    expect(JSON.stringify(m.seen[1].contents[2])).toContain('"error"');
    expect(r.steps[1].ok).toBe(true);
    expect(r.answer).toBe("€12.50.");
  });

  it("bad arguments become an error message that says what to fix", async () => {
    const m = scripted(calls({ name: "get_spending", args: { month: "December" } }), say("sorry"));
    const r = await runAgent("q", { callModel: m.callModel, ctx });
    expect(r.steps[0]).toMatchObject({ ok: false, error: 'month must look like "2026-12".' });
  });
});

describe("it always ends", () => {
  it("after the allowed rounds the model is told to answer in words, and what it says is used", async () => {
    const script = [...Array(MAX_ROUNDS).fill(calls({ name: "get_spending" })), say("Here is what I found.")];
    const m = scripted(...script);
    const r = await runAgent("q", { callModel: m.callModel, ctx });
    expect(r.modelCalls).toBe(MAX_ROUNDS + 1);
    expect(r.hitLimit).toBe(true);
    expect(r.answer).toBe("Here is what I found.");
    expect(m.seen.map((s) => s.allowTools)).toEqual([...Array(MAX_ROUNDS).fill(true), false]); // the last call may not use tools
    expect(m.seen[MAX_ROUNDS].contents.length).toBeLessThanOrEqual(13); // within what the server accepts
  });

  it("a model that keeps asking for tools anyway gets a polite fallback, not an endless loop", async () => {
    const m = scripted(...Array(MAX_ROUNDS + 3).fill(calls({ name: "get_spending" })));
    const r = await runAgent("q", { callModel: m.callModel, ctx });
    expect(r.answer).toBe(FALLBACK_ANSWER);
    expect(r.hitLimit).toBe(true);
    expect(m.callModel).toHaveBeenCalledTimes(MAX_ROUNDS + 1);
  });

  it("an error from the model (no network, over the daily limit) reaches the caller to explain", async () => {
    const callModel: CallModel = async () => {
      throw new Error("You've used today's 100 AI requests.");
    };
    await expect(runAgent("q", { callModel, ctx })).rejects.toThrow(/100 AI requests/);
  });
});
