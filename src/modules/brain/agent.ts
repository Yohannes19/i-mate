import { runTool, type ToolContext } from "../tools";

/** The Brain's tool-using loop, on the phone.
 *
 * It asks the model; if the model wants data it asks for a TOOL, the phone runs that tool on
 * its own database, and the result goes back in the next request; this repeats until the
 * model answers in words. The model is just a function (`callModel`), so the same loop runs in
 * the app (through the server), in unit tests (a scripted model) and in the evals (Gemini). */

export interface Part {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  thoughtSignature?: string;
}
export interface Content {
  role: "user" | "model";
  parts: Part[];
}

export type ModelReply =
  | { kind: "answer"; text: string }
  | { kind: "calls"; content: Content; calls: { name: string; args: Record<string, unknown> }[] };

/** `allowTools` is false on the last round, which forces an answer in words. */
export type CallModel = (contents: Content[], allowTools: boolean) => Promise<ModelReply>;

/** One lookup the model asked for. Kept so the person can see exactly what was looked up. */
export interface Step {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  value?: Record<string, unknown>;
  error?: string;
}

export interface AgentResult {
  answer: string;
  steps: Step[];
  /** How many times the model was called (each counts against the daily allowance). */
  modelCalls: number;
  /** True if it ran out of rounds and had to be told to answer with what it had. */
  hitLimit: boolean;
}

/** At most this many rounds of lookups per question; then the model must answer. */
export const MAX_ROUNDS = 4;

export const FALLBACK_ANSWER = "I couldn't finish looking that up. Try a more specific question.";

const weekday = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(new Date(`${iso}T12:00:00`));

/** The first message: today's date (the model has no clock) and the question. */
export function opening(question: string, today: string): Content {
  return { role: "user", parts: [{ text: `Today is ${weekday(today)} ${today}.` }, { text: question }] };
}

export async function runAgent(question: string, { callModel, ctx }: { callModel: CallModel; ctx: ToolContext }): Promise<AgentResult> {
  const contents: Content[] = [opening(question, ctx.today)];
  const steps: Step[] = [];
  let modelCalls = 0;

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    const allowTools = round < MAX_ROUNDS; // the last call must be an answer
    const reply = await callModel(contents, allowTools);
    modelCalls++;
    if (reply.kind === "answer") return { answer: reply.text, steps, modelCalls, hitLimit: round === MAX_ROUNDS };
    if (!allowTools) break; // asked for a tool when told not to: give up gracefully

    // Run what it asked for (together), and answer each request in the same order.
    const outcomes = await Promise.all(reply.calls.map((c) => runTool(c.name, c.args, ctx)));
    reply.calls.forEach((c, i) => {
      const o = outcomes[i];
      steps.push(o.ok ? { tool: c.name, args: c.args, ok: true, value: o.value } : { tool: c.name, args: c.args, ok: false, error: o.error });
    });
    contents.push(reply.content, {
      role: "user",
      parts: reply.calls.map((c, i) => {
        const o = outcomes[i];
        return { functionResponse: { name: c.name, response: o.ok ? { result: o.value } : { error: o.error } } };
      }),
    });
  }
  return { answer: FALLBACK_ANSWER, steps, modelCalls, hitLimit: true };
}
