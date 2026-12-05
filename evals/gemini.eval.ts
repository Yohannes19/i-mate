import "fake-indexeddb/auto";
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import { declarations } from "@/modules/tools";
import type { CallModel } from "@/modules/brain/agent";
import { DEFAULT_MODEL, SYSTEM_PROMPT } from "../worker/src/ai";
import { generate } from "../worker/src/gemini";
import { CASES } from "./cases";
import { agentSystem, formatReport, phoneRulesSystem, runSystem, summarise, type CaseResult } from "./run";

/** The LIVE eval: Gemini with tools against the question set, next to the phone rules.
 *
 * It talks to Google directly with YOUR key, using the very same request code, system prompt and
 * tools as the app. It costs free-tier quota (about 2 to 3 calls per question) and its answers vary
 * from run to run, so treat one run as a sample, and use EVAL_REPEATS to take several.
 *
 *   node scripts/eval-gemini.mjs                       (asks for the key, hidden)
 *   EVAL_MODEL=gemini-2.5-flash  EVAL_REPEATS=3  EVAL_DELAY_MS=4500  (optional settings)
 */

const key = process.env.GEMINI_API_KEY;
const model = process.env.EVAL_MODEL || DEFAULT_MODEL;
const delayMs = Number(process.env.EVAL_DELAY_MS ?? 4500); // the free tier allows only a few requests a minute
const repeats = Math.max(1, Number(process.env.EVAL_REPEATS ?? 1));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const usage = { calls: 0, inputTokens: 0, outputTokens: 0 };

/** Gemini as a CallModel, politely waiting between calls and retrying when it is busy or rate limited. */
function liveModel(apiKey: string): CallModel {
  return async (contents, allowTools) => {
    for (let attempt = 1; ; attempt++) {
      await sleep(delayMs);
      try {
        const turn = await generate({ apiKey, model, system: SYSTEM_PROMPT, contents, tools: declarations(), allowTools });
        usage.calls++;
        usage.inputTokens += turn.usage.inputTokens;
        usage.outputTokens += turn.usage.outputTokens;
        return turn.kind === "answer" ? { kind: "answer", text: turn.text } : { kind: "calls", content: turn.content, calls: turn.calls };
      } catch (error) {
        const { status, detail } = error as { status?: number; detail?: string };
        const retryable = status === 429 || (status !== undefined && status >= 500);
        if (!retryable || attempt >= 4) {
          throw new Error(`Gemini ${status ?? "network error"}${detail ? `: ${detail}` : ""}`); // the key is never in this text
        }
        console.log(`  (Gemini said ${status}; waiting ${20 * attempt}s and trying again)`);
        await sleep(20_000 * attempt);
      }
    }
  };
}

const row = (name: string, results: CaseResult[]) => {
  const s = summarise(results);
  const tools = s.toolAccuracy ? `${s.toolAccuracy.right}/${s.toolAccuracy.of}` : "-";
  return `${name.padEnd(38)} ${`${s.passed}/${s.total}`.padEnd(8)} ${`${s.percent}%`.padEnd(6)} ${tools.padEnd(13)} ${s.averageModelCalls}`;
};

describe.skipIf(!key)("Gemini with tools", () => {
  it(`answers the ${CASES.length} questions (${model}, ${repeats} run${repeats > 1 ? "s" : ""})`, async () => {
    const phone = await runSystem(await phoneRulesSystem(), CASES);
    const gemini: CaseResult[] = [];
    for (let run = 1; run <= repeats; run++) {
      console.log(`\n--- Gemini run ${run} of ${repeats} ---`);
      const system = await agentSystem(`${model} + tools`, liveModel(key!));
      gemini.push(...(await runSystem(system, CASES, (r) => console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.id}`))));
    }

    console.log(formatReport(`${model} + tools`, gemini));
    console.log("\n" + "system".padEnd(38) + " passed   rate   right tools   avg calls");
    console.log(row("phone rules (no AI model)", phone));
    console.log(row(`${model} + tools`, gemini));
    console.log(`\nGemini used ${usage.calls} model calls, ${usage.inputTokens} input tokens and ${usage.outputTokens} output tokens in total.`);

    mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
    const file = new URL(`./results/gemini-${model.replace(/[^a-z0-9.-]/gi, "_")}-${Date.now()}.json`, import.meta.url);
    writeFileSync(file, JSON.stringify({ model, repeats, usage, phone: summarise(phone), gemini: summarise(gemini), results: gemini }, null, 2));
    console.log(`Saved: ${file.pathname.split("/personalos/")[1] ?? file.pathname}`);
  });
});
