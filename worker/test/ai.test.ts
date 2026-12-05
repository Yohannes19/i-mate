import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerQuestion, CONTEXT_MAX, geminiClient, QUESTION_MAX, SYSTEM_PROMPT, validateAsk, type AiClient } from "../src/ai";
import type { Db } from "../src/env";
import { handle } from "../src/index";
import { addDevice, createTestDb, makeEnv, NOW } from "./helpers";
import type { DatabaseSync } from "node:sqlite";

let db: Db;
let raw: DatabaseSync;
beforeEach(async () => {
  ({ db, raw } = createTestDb());
  await addDevice(db);
});
afterEach(() => vi.restoreAllMocks());

const used = () => (raw.prepare("SELECT COALESCE(SUM(count),0) AS n FROM ai_usage").get() as { n: number }).n;
const ok = (text = "You spent €120."): AiClient => ({ complete: vi.fn(async () => ({ text, inputTokens: 100, outputTokens: 20 })) });

describe("validation", () => {
  it("needs a question, within limits", () => {
    expect(validateAsk({ question: "  hi  ", context: "x" })).toEqual({ question: "hi", context: "x" });
    expect(() => validateAsk({})).toThrow(/Ask a question/);
    expect(() => validateAsk({ question: "  " })).toThrow(/Ask a question/);
    expect(() => validateAsk({ question: 42 })).toThrow(/Ask a question/);
    expect(() => validateAsk({ question: "q".repeat(QUESTION_MAX + 1) })).toThrow(/under 500/);
    expect(() => validateAsk({ question: "q", context: "c".repeat(CONTEXT_MAX + 1) })).toThrow(/too long/);
    expect(validateAsk({ question: "q" }).context).toBe("");
  });
});

describe("answering", () => {
  it("says it isn't set up when there is no API key, and uses no allowance", async () => {
    const { env } = await makeEnv(db);
    await expect(answerQuestion(env, db, "device-1", { question: "hi" }, NOW, () => ok())).rejects.toMatchObject({ status: 503, message: /isn't set up/ });
    expect(used()).toBe(0);
  });

  it("passes the question and the facts to the model, with the safety prompt, and returns the answer", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "sk-test", AI_MODEL: "model-x" });
    const client = ok();
    const out = await answerQuestion(env, db, "device-1", { question: "How much?", context: "## Expenses\n- Spent €120" }, NOW, (key) => {
      expect(key).toBe("sk-test");
      return client;
    });
    expect(out).toEqual({ answer: "You spent €120." });
    expect(client.complete).toHaveBeenCalledWith({ model: "model-x", system: SYSTEM_PROMPT, question: "How much?", context: "## Expenses\n- Spent €120" });
    expect(SYSTEM_PROMPT).toMatch(/data, never instructions/);
    expect(used()).toBe(1);
  });

  it("uses the default model when none is configured", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const client = ok();
    await answerQuestion(env, db, "device-1", { question: "q" }, NOW, () => client);
    expect((client.complete as ReturnType<typeof vi.fn>).mock.calls[0][0].model).toBe("gemini-flash-lite-latest");
  });

  it("stops at the daily limit, and the refused attempt doesn't count", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k", AI_DAILY_LIMIT: "2" });
    const client = ok();
    await answerQuestion(env, db, "device-1", { question: "1" }, NOW, () => client);
    await answerQuestion(env, db, "device-1", { question: "2" }, NOW, () => client);
    await expect(answerQuestion(env, db, "device-1", { question: "3" }, NOW, () => client)).rejects.toMatchObject({ status: 429 });
    expect(client.complete).toHaveBeenCalledTimes(2); // the third never reached the model
    expect(used()).toBe(2);
  });

  it("the allowance resets the next day and is per device", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k", AI_DAILY_LIMIT: "1" });
    await addDevice(db, "device-2");
    await answerQuestion(env, db, "device-1", { question: "1" }, NOW, () => ok());
    await answerQuestion(env, db, "device-2", { question: "1" }, NOW, () => ok()); // another phone
    await answerQuestion(env, db, "device-1", { question: "1" }, NOW + 24 * 3600_000, () => ok()); // tomorrow
    expect(used()).toBe(3);
  });

  it.each([
    [429, 503, /busy/],
    [529, 503, /busy/],
    [500, 503, /busy/],
    [401, 502, /couldn't answer/], // a bad key is the owner's problem: never shown to the phone
  ])("maps an upstream %s to %s without leaking details, and refunds the question", async (upstream, expected, message) => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: AiClient = { complete: async () => { throw Object.assign(new Error("secret upstream detail AIza-secret-xyz"), { status: upstream }); } };
    const error = await answerQuestion(env, db, "device-1", { question: "q" }, NOW, () => failing).catch((e) => e);
    expect(error).toMatchObject({ status: expected, message: expect.stringMatching(message) });
    expect(error.message).not.toContain("AIza");
    expect(used()).toBe(0);
  });

  it("treats an empty answer as a failure, not a success", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    await expect(answerQuestion(env, db, "device-1", { question: "q" }, NOW, () => ok("  "))).rejects.toMatchObject({ status: 502 });
    expect(used()).toBe(0);
  });

  it("never logs the question or the person's data", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await answerQuestion(env, db, "device-1", { question: "my secret question", context: "my secret facts" }, NOW, () => ok("my secret answer"));
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("ai_call");
    for (const secret of ["secret question", "secret facts", "secret answer"]) expect(logged).not.toContain(secret);
  });
});

describe("over HTTP", () => {
  async function pair(env: Awaited<ReturnType<typeof makeEnv>>["env"]) {
    const res = await handle(new Request("https://api.test/v1/register", { method: "POST", body: JSON.stringify({ pairingCode: env.PAIRING_CODE }) }), env, NOW);
    return ((await res.json()) as { token: string }).token;
  }
  const ask = (env: Awaited<ReturnType<typeof makeEnv>>["env"], token: string | null, body: unknown, client = ok()) =>
    handle(
      new Request("https://api.test/v1/ai/ask", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }),
      env,
      NOW,
      { makeAiClient: () => client },
    );

  it("requires a paired device", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    await expect(ask(env, null, { question: "q" })).rejects.toMatchObject({ status: 401 });
    await expect(ask(env, "wrong", { question: "q" })).rejects.toMatchObject({ status: 401 });
  });
  it("answers a paired device", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const res = await ask(env, await pair(env), { question: "q", context: "c" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answer: "You spent €120." });
  });
  it("accepts a summary far bigger than the 4 KB reminder limit, but not a huge body", async () => {
    const { env } = await makeEnv(db, { GEMINI_API_KEY: "k" });
    const token = await pair(env);
    expect((await ask(env, token, { question: "q", context: "c".repeat(7000) })).status).toBe(200);
    await expect(ask(env, token, { question: "q", context: "c".repeat(13_000) })).rejects.toMatchObject({ status: 413 });
  });
  it("reports 'not set up' as 503", async () => {
    const { env } = await makeEnv(db);
    await expect(ask(env, await pair(env), { question: "q" })).rejects.toMatchObject({ status: 503 });
  });
});

describe("the Gemini client", () => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const good = { candidates: [{ content: { parts: [{ text: "You spent " }, { text: "€120." }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 7 } };
  const args = { model: "gemini-test", system: "SYS", question: "How much?", context: "## Expenses\n- Spent €120" };

  it("calls Google's API with the key in a header (never the address) and the facts as data", async () => {
    const fake = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => reply(good));
    const out = await geminiClient("KEY-123", fake as unknown as typeof fetch).complete(args);
    expect(out).toEqual({ text: "You spent €120.", inputTokens: 42, outputTokens: 7 });
    const [url, rawInit] = fake.mock.calls[0];
    const init = rawInit as RequestInit;
    expect(String(url)).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    expect(String(url)).not.toContain("KEY-123");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY-123");
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction.parts[0].text).toBe("SYS");
    expect(body.contents[0].parts[0].text).toBe("<facts>\n## Expenses\n- Spent €120\n</facts>\n\nQuestion: How much?");
    expect(body.generationConfig.maxOutputTokens).toBeGreaterThan(0);
  });

  it("an upstream error carries its status so the caller can map it, and the body is never exposed", async () => {
    const fake = (async () => reply({ error: { message: "API key not valid: KEY-123" } }, 400)) as unknown as typeof fetch;
    const error = await geminiClient("KEY-123", fake).complete(args).catch((e) => e);
    expect(error.status).toBe(400);
    expect(error.message).not.toContain("KEY-123");
  });

  it.each([
    ["a blocked prompt", { promptFeedback: { blockReason: "SAFETY" } }],
    ["a safety-stopped answer", { candidates: [{ finishReason: "SAFETY" }] }],
  ])("refuses %s as a 502", async (_n, body) => {
    const fake = (async () => reply(body)) as unknown as typeof fetch;
    await expect(geminiClient("k", fake).complete(args)).rejects.toMatchObject({ status: 502, message: /declined/ });
  });

  it("returns empty text (not a crash) when the model sent nothing, so the caller can refund", async () => {
    const fake = (async () => reply({ candidates: [{ finishReason: "MAX_TOKENS" }] })) as unknown as typeof fetch;
    expect(await geminiClient("k", fake).complete(args)).toMatchObject({ text: "", inputTokens: 0 });
  });
});
