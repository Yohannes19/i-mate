import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, API_URL, clearSession, getEmail, getSession, getToken, saveSession } from "./api";
import { createDatabase } from "./db";

afterEach(() => vi.unstubAllGlobals());

const reply = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, ...init });
const stubFetch = (response: Response | (() => Response | Promise<Response>)) => {
  const fn = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => (typeof response === "function" ? response() : response.clone()));
  vi.stubGlobal("fetch", fn);
  return fn;
};
const headersOf = (fn: ReturnType<typeof stubFetch>) => fn.mock.calls[0][1]?.headers as Record<string, string>;

describe("the server address", () => {
  it("is set for these tests (from .env)", () => {
    expect(API_URL).toMatch(/^https:\/\//);
  });
});

describe("what is sent", () => {
  const session = { token: "tok", deviceId: "dev" };

  it("a device call carries the account's token AND this device's id", async () => {
    const fn = stubFetch(reply({ ok: true }));
    await api.putSubscription(session, "https://push.example/x");
    expect(headersOf(fn)).toMatchObject({ authorization: "Bearer tok", "x-device-id": "dev", "content-type": "application/json" });
  });

  it("the AI carries only the token: it belongs to the person, not the device", async () => {
    const fn = stubFetch(reply({ answer: "hi" }));
    await api.aiChat("tok", { contents: [], tools: [], allowTools: true });
    expect(headersOf(fn).authorization).toBe("Bearer tok");
    expect(headersOf(fn)["x-device-id"]).toBeUndefined();
  });

  it("sign-up sends the invite code as a header, trimmed, and no token", async () => {
    const fn = stubFetch(reply({}, { headers: { "set-auth-token": "new-token" } }));
    expect(await api.signUp("a@example.test", "long enough password", "  code  ")).toBe("new-token");
    expect(headersOf(fn)["x-invite-code"]).toBe("code");
    expect(headersOf(fn).authorization).toBeUndefined();
    expect(JSON.parse(String(fn.mock.calls[0][1]?.body))).toEqual({ name: "a", email: "a@example.test", password: "long enough password" });
    expect(String(fn.mock.calls[0][0])).toMatch(/\/api\/auth\/sign-up\/email$/);
  });

  it("sign-in takes the token from the response HEADER (where the server puts it)", async () => {
    stubFetch(reply({ user: {} }, { headers: { "set-auth-token": "abc.def" } }));
    expect(await api.signIn("a@example.test", "pw")).toBe("abc.def");
  });

  it("refuses to treat a response with no token as a sign-in", async () => {
    stubFetch(reply({ user: {} }));
    await expect(api.signIn("a@example.test", "pw")).rejects.toMatchObject({ status: 502 });
  });
});

describe("what people are told", () => {
  const fail = (status: number, body: unknown) => stubFetch(() => new Response(JSON.stringify(body), { status }));

  it.each([
    ["INVALID_EMAIL_OR_PASSWORD", "That email or password isn't right."],
    ["USER_ALREADY_EXISTS", "There is already an account with that email. Sign in instead."],
    ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "There is already an account with that email. Sign in instead."],
    ["PASSWORD_TOO_SHORT", "Use a longer password (at least 10 characters)."],
  ])("turns the server code %s into plain words", async (code, text) => {
    fail(400, { code, message: "technical text" });
    await expect(api.signIn("a@example.test", "pw")).rejects.toMatchObject({ message: text });
  });

  it("passes our own server's messages through (for example the wrong invite code)", async () => {
    fail(403, { error: "That invite code isn't right." });
    await expect(api.signUp("a@example.test", "long enough password", "x")).rejects.toMatchObject({ status: 403, message: "That invite code isn't right." });
  });

  it("too many tries gets one clear message, whatever the server wrote", async () => {
    fail(429, { message: "Too many requests. Please try again later." });
    await expect(api.signIn("a@example.test", "pw")).rejects.toMatchObject({ status: 429, message: "Too many tries. Wait a minute, then try again." });
  });

  it("no connection is reported as one, and counts as temporary", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("offline");
    });
    const error = await api.config().catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
    expect(error.transient).toBe(true);
  });

  it("a rejected sign-in is NOT temporary (retrying won't help), a server hiccup is", () => {
    expect(new ApiError(401, "x").transient).toBe(false);
    expect(new ApiError(503, "x").transient).toBe(true);
  });
});

describe("the sign-in kept on this device", () => {
  it("stores token, device and email, and forgets all three together", async () => {
    const db = createDatabase(`test-${Math.random()}`);
    expect(await getSession(db)).toBeNull();
    await saveSession("tok", "dev", "me@example.test", db);
    expect(await getSession(db)).toEqual({ token: "tok", deviceId: "dev" });
    expect(await getToken(db)).toBe("tok");
    expect(await getEmail(db)).toBe("me@example.test");
    await clearSession(db);
    expect(await getSession(db)).toBeNull();
    expect(await getToken(db)).toBeNull();
    expect(await getEmail(db)).toBeNull();
  });

  it("a token without a device is not a usable session", async () => {
    const db = createDatabase(`test-${Math.random()}`);
    await db.settings.put({ key: "apiToken", value: "tok" });
    expect(await getSession(db)).toBeNull();
    expect(await getToken(db)).toBe("tok");
  });
});
