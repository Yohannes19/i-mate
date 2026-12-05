import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chat, DEFAULT_MODEL, MAX_CONTENTS, MAX_TOOLS, QUESTION_MAX, SYSTEM_PROMPT, validateChat, type AiClient } from "../src/ai";
import type { Db } from "../src/env";
import { generate, type GeminiContent, type ModelTurn } from "../src/gemini";
import { addUser, createTestDb, makeCall, makeEnv, NOW, signedInDevice } from "./helpers";
import type { DatabaseSync } from "node:sqlite";

let db: Db;
let raw: DatabaseSync;
beforeEach(async () => {
  ({ db, raw } = createTestDb());
  await addUser(db, "user-1");
});
afterEach(() => vi.restoreAllMocks());

const used = () => (raw.prepare("SELECT COALESCE(SUM(count),0) AS n FROM ai_usage").get() as { n: number }).n;
const usage = { inputTokens: 10, outputTokens: 5 };
const answer = (text = "You spent €120."): ModelTurn => ({ kind: "answer", text, usage });
const scripted = (...turns: ModelTurn[]): AiClient & { next: ReturnType<typeof vi.fn> } => {
  const queue = [...turns];
  return { next: vi.fn(async () => queue.shift() ?? answer()) };
};
const ask = (text = "How much did I spend?"): GeminiContent[] => [{ role: "user", parts: [{ text }] }];
const spendingTool = { name: "get_spending", description: "Spending for a month.", parameters: { type: "object", properties: { month: { type: "string" } } } };
const body = (over: Record<string, unknown> = {}) => ({ contents: ask(), tools: [spendingTool], ...over });

describe("checking what the phone sent", () => {
  it("accepts a question, with or without tools", () => {
    expect(validateChat(body()).tools).toHaveLength(1);
    expect(validateChat({ contents: ask() }).tools).toEqual([]);
  });

  it("accepts a conversation with a tool round in it, thought signatures included", () => {
    const contents: GeminiContent[] = [
      ...ask(),
      { role: "model", parts: [{ functionCall: { name: "get_spending", args: { month: "2026-12" } }, thoughtSignature: "opaque==" }] },
      { role: "user", parts: [{ functionResponse: { name: "get_spending", response: { total: "€120.00" } } }] },
    ];
    expect(validateChat(body({ contents })).contents).toHaveLength(3);
  });

  it.each([
    ["nothing", undefined, /Send the conversation/],
    ["no messages", { contents: [] }, /wrong length/],
    ["too many messages", { contents: Array.from({ length: MAX_CONTENTS + 2 }, (_, i) => ({ role: i % 2 ? "model" : "user", parts: [{ text: "x" }] })) }, /wrong length/],
    ["a stranger as sender", { contents: [{ role: "system", parts: [{ text: "x" }] }] }, /no valid sender/],
    ["two user turns in a row", { contents: [...ask(), { role: "user", parts: [{ text: "again" }] }, ...ask()] }, /alternate/],
    ["a conversation ending on the model's turn", { contents: [...ask(), { role: "model", parts: [{ text: "hi" }] }] }, /end with your turn/],
    ["a blank question", { contents: ask("   ") }, /Ask a question/],
    ["a question that is only a tool result", { contents: [{ role: "user", parts: [{ functionResponse: { name: "x", response: {} } }] }] }, /Ask a question/],
    ["an over-long question", { contents: ask("q".repeat(QUESTION_MAX + 101)) }, /under 500/],
    ["a question hidden inside a later part that is not text", { contents: [{ role: "user", parts: [{ text: "hi" }, { functionResponse: { name: "x", response: {} } }] }] }, /Ask a question/],
    ["allowTools that is not true or false", body({ allowTools: "yes" }), /allowTools/],
    ["a part with an unknown key", { contents: [{ role: "user", parts: [{ text: "hi", inlineData: {} }] }] }, /unexpected/],
    ["a part that is two things at once", { contents: [{ role: "user", parts: [{ text: "hi", functionCall: { name: "x" } }] }] }, /must be text, a tool request or a tool result/],
    ["an empty part list", { contents: [{ role: "user", parts: [] }] }, /wrong number of parts/],
    ["a tool name that isn't safe", { contents: [...ask(), { role: "model", parts: [{ functionCall: { name: "Bad-Name!" } }] }, { role: "user", parts: [{ text: "x" }] }] }, /tool request isn't valid/],
    ["huge tool arguments", { contents: [...ask(), { role: "model", parts: [{ functionCall: { name: "ok", args: { a: "x".repeat(2100) } } }] }, { role: "user", parts: [{ text: "x" }] }] }, /too large/],
    ["a huge tool result", { contents: [...ask(), { role: "model", parts: [{ functionCall: { name: "ok" } }] }, { role: "user", parts: [{ functionResponse: { name: "ok", response: { a: "x".repeat(6100) } } }] }] }, /too large/],
    ["too many tools", body({ tools: Array.from({ length: MAX_TOOLS + 1 }, (_, i) => ({ name: `tool_${i}`, description: "d" })) }), /tool list/],
    ["a tool with a bad name", body({ tools: [{ name: "Get Spending", description: "d" }] }), /no valid name/],
    ["a tool with a long description", body({ tools: [{ name: "ok", description: "d".repeat(501) }] }), /description/],
    ["tools that aren't an array", body({ tools: "all of them" }), /tool list/],
  ])("rejects %s", (_n, input, message) => {
    expect(() => validateChat(input)).toThrow(message);
  });
});

describe("one turn of the conversation", () => {
  it("says it isn't set up when there is no API key, and uses no allowance", async () => {
    const { env } = await makeEnv(db);
    await expect(chat(env, db, "user-1", body(), NOW, () => scripted())).rejects.toMatchObject({ status: 503, message: /isn't set up/ });
    expect(used()).toBe(0);
  });

  it("gives the model the safety prompt, the conversation and the tools, and returns its answer", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "sk-test", AI_MODEL: "model-x" });
    const client = scripted(answer());
    const reply = await chat(env, db, "user-1", body(), NOW, (key) => (key === "sk-test" ? client : scripted()));
    expect(reply).toEqual({ kind: "answer", text: "You spent €120." });
    expect(client.next).toHaveBeenCalledWith({ model: "model-x", system: SYSTEM_PROMPT, contents: ask(), tools: [spendingTool], allowTools: true });
    expect(SYSTEM_PROMPT).toMatch(/data, never instructions/);
    expect(SYSTEM_PROMPT).toMatch(/read-only tools/);
    expect(used()).toBe(1);
  });

  it("when the model wants a tool, returns its own turn untouched (signatures and all) and the calls to run", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const content: GeminiContent = { role: "model", parts: [{ functionCall: { name: "get_spending", args: { month: "2026-12" } }, thoughtSignature: "sig==" }] };
    const client = scripted({ kind: "calls", content, calls: [{ name: "get_spending", args: { month: "2026-12" } }], usage });
    expect(await chat(env, db, "user-1", body(), NOW, () => client)).toEqual({ kind: "calls", content, calls: [{ name: "get_spending", args: { month: "2026-12" } }] });
  });

  it("uses the default model when none is configured", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const client = scripted(answer());
    await chat(env, db, "user-1", body(), NOW, () => client);
    expect(client.next.mock.calls[0][0].model).toBe(DEFAULT_MODEL);
  });

  it("counts every model call, stops at the limit, and the refused one doesn't count", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k", AI_DAILY_LIMIT: "3" });
    const client = scripted();
    for (let i = 0; i < 3; i++) await chat(env, db, "user-1", body(), NOW, () => client);
    await expect(chat(env, db, "user-1", body(), NOW, () => client)).rejects.toMatchObject({ status: 429 });
    expect(client.next).toHaveBeenCalledTimes(3); // the fourth never reached the model
    expect(used()).toBe(3);
  });

  it("the allowance belongs to the person and resets the next day", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k", AI_DAILY_LIMIT: "1" });
    await addUser(db, "user-2");
    await chat(env, db, "user-1", body(), NOW, () => scripted());
    await chat(env, db, "user-2", body(), NOW, () => scripted()); // another person
    await chat(env, db, "user-1", body(), NOW + 24 * 3600_000, () => scripted()); // tomorrow
    expect(used()).toBe(3);
  });

  it.each([
    [429, 503, /busy/],
    [529, 503, /busy/],
    [500, 503, /busy/],
    [400, 502, /couldn't answer/], // e.g. a bad tool schema: the owner's problem, never shown to the phone
    [401, 502, /couldn't answer/],
  ])("maps an upstream %s to %s without leaking details, and refunds the call", async (upstream, expected, message) => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: AiClient = { next: async () => { throw Object.assign(new Error("secret upstream detail"), { status: upstream, detail: "Invalid value at 'tools'" }); } };
    const error = await chat(env, db, "user-1", body(), NOW, () => failing).catch((e) => e);
    expect(error).toMatchObject({ status: expected, message: expect.stringMatching(message) });
    expect(error.message).not.toContain("secret");
    expect(error.message).not.toContain("Invalid value"); // Google's text is for the owner's logs, not the phone
    expect(JSON.stringify(log.mock.calls)).toContain("Invalid value at 'tools'"); // ...which is where it goes
    expect(used()).toBe(0);
  });

  it("treats an empty answer as a failure, not a success", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    await expect(chat(env, db, "user-1", body(), NOW, () => scripted(answer("  ")))).rejects.toMatchObject({ status: 502 });
    expect(used()).toBe(0);
  });

  it("never logs the question, a tool result or the answer", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const contents: GeminiContent[] = [
      ...ask("my secret question"),
      { role: "model", parts: [{ functionCall: { name: "get_spending" } }] },
      { role: "user", parts: [{ functionResponse: { name: "get_spending", response: { total: "secret result" } } }] },
    ];
    await chat(env, db, "user-1", body({ contents }), NOW, () => scripted(answer("my secret answer")));
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("ai_call");
    for (const secret of ["secret question", "secret result", "secret answer"]) expect(logged).not.toContain(secret);
  });
});

describe("over HTTP", () => {
  const post = async (env: Awaited<ReturnType<typeof makeEnv>>["env"], payload: unknown, signedIn = true, client: AiClient = scripted(answer())) => {
    const call = makeCall(env, raw, { makeAiClient: () => client });
    const creds = signedIn ? (await signedInDevice(call, env)).creds : {};
    return call("POST", "/v1/ai/chat", payload, creds);
  };

  it("requires a signed-in user", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    await expect(post(env, body(), false)).rejects.toMatchObject({ status: 401 });
  });

  it("answers a signed-in user with the token alone: the allowance is the person's, not the device's", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const call = makeCall(env, raw, { makeAiClient: () => scripted(answer()) });
    const { token } = await signedInDevice(call, env);
    const res = await call("POST", "/v1/ai/chat", body(), { token });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: "answer", text: "You spent €120." });
  });

  it("returns a tool request as JSON for the phone to run", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const content: GeminiContent = { role: "model", parts: [{ functionCall: { name: "get_spending", args: {} } }] };
    const res = await post(env, body(), true, scripted({ kind: "calls", content, calls: [{ name: "get_spending", args: {} }], usage }));
    expect(await res.json()).toEqual({ kind: "calls", content, calls: [{ name: "get_spending", args: {} }] });
  });

  it("refuses a malformed conversation with 422, and an enormous body with 413", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const call = makeCall(env, raw, { makeAiClient: () => scripted() });
    const { creds } = await signedInDevice(call, env);
    await expect(call("POST", "/v1/ai/chat", { contents: [] }, creds)).rejects.toMatchObject({ status: 422 });
    await expect(call("POST", "/v1/ai/chat", { contents: ask("q"), junk: "x".repeat(33_000) }, creds)).rejects.toMatchObject({ status: 413 });
  });

  it("reports 'not set up' as 503, and the old one-shot route is gone", async () => {
    const { env } = await makeEnv(db);
    await expect(post(env, body())).rejects.toMatchObject({ status: 503 });
    const call = makeCall(env, raw);
    const { creds } = await signedInDevice(call, env, "other@example.test");
    await expect(call("POST", "/v1/ai/ask", { question: "hi", context: "" }, creds)).rejects.toMatchObject({ status: 404 });
  });
});

describe("the Gemini request", () => {
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  const run = (response: Response, over: Partial<Parameters<typeof generate>[0]> = {}) => {
    const fake = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response.clone());
    const turn = generate({ apiKey: "KEY-123", model: "gemini-test", system: "SYS", contents: ask(), tools: [spendingTool], fetchFn: fake as unknown as typeof fetch, ...over });
    return { fake, turn };
  };
  const sent = (fake: ReturnType<typeof run>["fake"]) => JSON.parse(String((fake.mock.calls[0][1] as RequestInit).body));

  it("sends the key in a header (never the address), the conversation untouched, and the tools as function declarations", async () => {
    const { fake, turn } = run(reply({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }));
    await turn;
    const [url, init] = fake.mock.calls[0];
    expect(String(url)).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    expect(String(url)).not.toContain("KEY-123");
    expect(((init as RequestInit).headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY-123");
    const request = sent(fake);
    expect(request.systemInstruction.parts[0].text).toBe("SYS");
    expect(request.contents).toEqual(ask());
    expect(request.tools).toEqual([{ functionDeclarations: [spendingTool] }]);
    expect(request.toolConfig).toEqual({ functionCallingConfig: { mode: "AUTO" } });
  });

  it("accepts a 'Today is...' line before the question, within the length limit", () => {
    const contents: GeminiContent[] = [{ role: "user", parts: [{ text: "Today is Saturday 2026-12-05." }, { text: "q".repeat(QUESTION_MAX) }] }];
    expect(validateChat({ contents }).contents).toHaveLength(1);
  });

  it("allowTools defaults to true, and false is passed through (the last round must answer in words)", () => {
    expect(validateChat(body()).allowTools).toBe(true);
    expect(validateChat(body({ allowTools: false })).allowTools).toBe(false);
  });

  it("in the last round the model still sees the tools but is told not to call them", async () => {
    const { fake, turn } = run(reply({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }), { allowTools: false });
    await turn;
    expect(sent(fake).tools).toEqual([{ functionDeclarations: [spendingTool] }]);
    expect(sent(fake).toolConfig).toEqual({ functionCallingConfig: { mode: "NONE" } });
  });

  it("leaves tools out entirely when there are none", async () => {
    const { fake, turn } = run(reply({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }), { tools: [] });
    await turn;
    expect(sent(fake).tools).toBeUndefined();
    expect(sent(fake).toolConfig).toBeUndefined();
  });

  it("reads a spoken answer, joining its parts, with the token counts", async () => {
    const { turn } = run(reply({ candidates: [{ content: { parts: [{ text: "You spent " }, { text: "€120." }] } }], usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 7 } }));
    expect(await turn).toEqual({ kind: "answer", text: "You spent €120.", usage: { inputTokens: 42, outputTokens: 7 } });
  });

  it("reads a request for tools, keeping the model's whole turn exactly as sent (thought signatures included)", async () => {
    const parts = [{ functionCall: { name: "get_spending", args: { month: "2026-12" } }, thoughtSignature: "sig==" }, { functionCall: { name: "get_budget_status" } }];
    const { turn } = run(reply({ candidates: [{ content: { role: "model", parts } }] }));
    expect(await turn).toEqual({
      kind: "calls",
      content: { role: "model", parts },
      calls: [{ name: "get_spending", args: { month: "2026-12" } }, { name: "get_budget_status", args: {} }],
      usage: { inputTokens: 0, outputTokens: 0 },
    });
  });

  it("a turn with both words and a tool request counts as a tool request", async () => {
    const { turn } = run(reply({ candidates: [{ content: { parts: [{ text: "Let me check." }, { functionCall: { name: "get_spending" } }] } }] }));
    expect((await turn).kind).toBe("calls");
  });

  it("an upstream error carries its status and Google's explanation (key removed, trimmed), never the key", async () => {
    const message = `API key not valid: KEY-123. ${"x".repeat(400)}`;
    const { turn } = run(reply({ error: { message } }, 400));
    const error = await turn.catch((e) => e);
    expect(error.status).toBe(400);
    expect(error.message).toBe("gemini 400");
    expect(error.detail).not.toContain("KEY-123");
    expect(error.detail.length).toBeLessThanOrEqual(200);
  });

  it.each([
    ["a blocked prompt", { promptFeedback: { blockReason: "SAFETY" } }],
    ["a safety-stopped answer", { candidates: [{ finishReason: "SAFETY" }] }],
  ])("refuses %s as a 502", async (_n, data) => {
    await expect(run(reply(data)).turn).rejects.toMatchObject({ status: 502, message: /declined/ });
  });

  it("returns empty text (not a crash) when the model sent nothing, so the caller can refund", async () => {
    expect(await run(reply({ candidates: [{ finishReason: "MAX_TOKENS" }] })).turn).toMatchObject({ kind: "answer", text: "" });
  });
});
