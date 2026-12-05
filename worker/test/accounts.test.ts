import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_PASSWORD_LENGTH, SESSION_DAYS } from "../src/auth";
import type { Db } from "../src/env";
import { corsHeaders } from "../src/http";
import { APP_ORIGIN, createTestDb, makeCall, makeEnv, PASSWORD, signedInDevice, signUp } from "./helpers";
import type { DatabaseSync } from "node:sqlite";

let db: Db;
let raw: DatabaseSync;
beforeEach(() => {
  ({ db, raw } = createTestDb());
});
afterEach(() => vi.restoreAllMocks());

const count = (table: string) => (raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const setup = async (over = {}) => {
  const { env } = await makeEnv(db, over);
  return { env, call: makeCall(env, raw) };
};
const signUpRequest = (call: ReturnType<typeof makeCall>, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  call("POST", "/api/auth/sign-up/email", { name: "Someone", ...body }, { headers });

describe("creating an account needs the invite code", () => {
  it("refuses a wrong or missing code, and creates nothing", async () => {
    const { call } = await setup();
    await expect(signUpRequest(call, { email: "a@example.test", password: PASSWORD }, { "x-invite-code": "guess" })).rejects.toMatchObject({ status: 403 });
    await expect(signUpRequest(call, { email: "a@example.test", password: PASSWORD })).rejects.toMatchObject({ status: 403 });
    expect(count('"user"')).toBe(0);
  });

  it("accepts the right code and returns a token for the new session", async () => {
    const { env, call } = await setup();
    const res = await signUpRequest(call, { email: "a@example.test", password: PASSWORD }, { "x-invite-code": env.PAIRING_CODE });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-auth-token")).toBeTruthy();
    expect(count('"user"')).toBe(1);
  });

  it("anyone may sign up when the owner has opened sign-up, and not otherwise", async () => {
    const { call } = await setup({ SIGNUP_MODE: "open" });
    expect((await signUpRequest(call, { email: "a@example.test", password: PASSWORD })).status).toBe(200);
    const { call: closed } = await setup({ SIGNUP_MODE: "invite" });
    await expect(signUpRequest(closed, { email: "b@example.test", password: PASSWORD })).rejects.toMatchObject({ status: 403 });
  });
});

describe("passwords and sign-in", () => {
  it(`refuses a password under ${MIN_PASSWORD_LENGTH} characters`, async () => {
    const { env, call } = await setup();
    const res = await signUpRequest(call, { email: "a@example.test", password: "x".repeat(MIN_PASSWORD_LENGTH - 1) }, { "x-invite-code": env.PAIRING_CODE });
    expect(res.status).toBe(400);
    expect(count('"user"')).toBe(0);
  });

  it("stores the password hashed, never as typed", async () => {
    const { env, call } = await setup();
    await signUp(call, env, "a@example.test", "my very secret passphrase");
    const stored = raw.prepare("SELECT password FROM account").get() as { password: string };
    expect(stored.password).toBeTruthy();
    expect(stored.password).not.toContain("my very secret passphrase");
  });

  it("one email, one account, whatever the capitals", async () => {
    const { env, call } = await setup();
    await signUp(call, env, "Same@Example.test");
    const again = await signUpRequest(call, { email: "same@example.test", password: PASSWORD }, { "x-invite-code": env.PAIRING_CODE });
    expect(again.ok).toBe(false);
    expect(count('"user"')).toBe(1);
  });

  it("signs in with the right password, and refuses the wrong one without saying which part was wrong", async () => {
    const { env, call } = await setup();
    await signUp(call, env, "a@example.test");
    const good = await call("POST", "/api/auth/sign-in/email", { email: "a@example.test", password: PASSWORD });
    expect(good.status).toBe(200);
    expect(good.headers.get("set-auth-token")).toBeTruthy();
    const wrongPassword = await call("POST", "/api/auth/sign-in/email", { email: "a@example.test", password: "not the password" });
    const wrongEmail = await call("POST", "/api/auth/sign-in/email", { email: "nobody@example.test", password: PASSWORD });
    expect(wrongPassword.status).toBe(401);
    expect(wrongEmail.status).toBe(401);
    expect(await wrongPassword.text()).toBe(await wrongEmail.text());
  });

  it("keeps a session for 90 days", async () => {
    const { env, call } = await setup();
    await signUp(call, env);
    const row = raw.prepare("SELECT createdAt, expiresAt FROM session").get() as { createdAt: string; expiresAt: string };
    const days = (new Date(row.expiresAt).getTime() - new Date(row.createdAt).getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(SESSION_DAYS);
  });
});

describe("the bearer token", () => {
  it("is what proves who is calling; nothing else gets in", async () => {
    const { env, call } = await setup();
    const token = await signUp(call, env);
    expect((await call("POST", "/v1/devices", undefined, { token })).status).toBe(201);
    await expect(call("POST", "/v1/devices")).rejects.toMatchObject({ status: 401 });
    await expect(call("POST", "/v1/devices", undefined, { token: "not-a-token" })).rejects.toMatchObject({ status: 401 });
    await expect(call("POST", "/v1/devices", undefined, { token: `${token}tampered` })).rejects.toMatchObject({ status: 401 });
    await expect(call("POST", "/v1/devices", undefined, { headers: { authorization: `Basic ${token}` } })).rejects.toMatchObject({ status: 401 });
  });

  it("stops working after sign-out", async () => {
    const { env, call } = await setup();
    const token = await signUp(call, env);
    expect((await call("POST", "/api/auth/sign-out", {}, { token })).status).toBe(200);
    await expect(call("POST", "/v1/devices", undefined, { token })).rejects.toMatchObject({ status: 401 });
  });

  it("an expired session is refused", async () => {
    const { env, call } = await setup();
    const token = await signUp(call, env);
    raw.prepare("UPDATE session SET expiresAt = ?").run(new Date(Date.now() - 1000).toISOString());
    await expect(call("POST", "/v1/devices", undefined, { token })).rejects.toMatchObject({ status: 401 });
  });
});

describe("devices belong to their user", () => {
  it("a device must be named, and must be yours", async () => {
    const { env, call } = await setup();
    const alice = await signedInDevice(call, env, "alice@example.test");
    const bob = await signedInDevice(call, env, "bob@example.test");
    const body = { title: "Private", dueAt: Date.now() + 1000, repeat: "none", timezone: "Europe/Berlin" };

    // No device header, or someone else's device id: refused, and nothing is written.
    await expect(call("PUT", "/v1/reminders/reminder-1", body, { token: alice.token })).rejects.toMatchObject({ status: 401 });
    await expect(call("PUT", "/v1/reminders/reminder-1", body, { token: bob.token, deviceId: alice.deviceId })).rejects.toMatchObject({ status: 401 });
    expect(count("reminders")).toBe(0);

    expect((await call("PUT", "/v1/reminders/reminder-1", body, alice.creds)).status).toBe(200);
    // Bob can't read Alice's waiting messages or push address either.
    await expect(call("POST", "/v1/inbox/claim", undefined, { token: bob.token, deviceId: alice.deviceId })).rejects.toMatchObject({ status: 401 });
    await expect(call("PUT", "/v1/push-subscription", { endpoint: "https://push.example.test/x" }, { token: bob.token, deviceId: alice.deviceId })).rejects.toMatchObject({ status: 401 });
  });

  it("one person can have several devices, each with its own reminders", async () => {
    const { env, call } = await setup();
    const phone = await signedInDevice(call, env, "me@example.test");
    const second = (await (await call("POST", "/v1/devices", undefined, { token: phone.token })).json()) as { deviceId: string };
    expect(second.deviceId).not.toBe(phone.deviceId);
    expect(count("devices")).toBe(2);
    expect((await call("PUT", "/v1/push-subscription", { endpoint: "https://push.example.test/two" }, { token: phone.token, deviceId: second.deviceId })).status).toBe(200);
  });

  it("removing a device removes its reminders and waiting messages, and only its own", async () => {
    const { env, call } = await setup();
    const a = await signedInDevice(call, env, "a@example.test");
    const b = await signedInDevice(call, env, "b@example.test");
    for (const d of [a, b]) await call("PUT", "/v1/reminders/r-" + d.deviceId.slice(0, 8), { title: "x", dueAt: Date.now() + 1000, repeat: "none", timezone: "Europe/Berlin" }, d.creds);
    expect(count("reminders")).toBe(2);
    expect((await call("DELETE", "/v1/device", undefined, a.creds)).status).toBe(200);
    expect(count("devices")).toBe(1);
    expect(count("reminders")).toBe(1);
  });

  it("deleting an account removes everything of theirs: sessions, devices, reminders, AI counts", async () => {
    const { env, call } = await setup();
    const me = await signedInDevice(call, env, "gone@example.test");
    const other = await signedInDevice(call, env, "stays@example.test");
    await call("PUT", "/v1/reminders/reminder-of-me", { title: "x", dueAt: Date.now() + 1000, repeat: "none", timezone: "Europe/Berlin" }, me.creds);
    raw.prepare("INSERT INTO ai_usage (user_id, day, count) SELECT id, '2026-12-03', 3 FROM \"user\" WHERE email = 'gone@example.test'").run();
    raw.prepare('DELETE FROM "user" WHERE email = ?').run("gone@example.test");
    expect(count('"user"')).toBe(1);
    expect(count("session")).toBe(1);
    expect(count("account")).toBe(1);
    expect(count("devices")).toBe(1);
    expect(count("reminders")).toBe(0);
    expect(count("ai_usage")).toBe(0);
    await expect(call("POST", "/v1/devices", undefined, { token: me.token })).rejects.toMatchObject({ status: 401 });
    expect((await call("POST", "/v1/devices", undefined, { token: other.token })).status).toBe(201);
  });
});

describe("abuse protection", () => {
  it("slows down password guessing from one address", async () => {
    const { env, call } = await setup();
    await signUp(call, env, "a@example.test");
    const attempt = () => call("POST", "/api/auth/sign-in/email", { email: "a@example.test", password: "wrong wrong wrong" }, { headers: { "cf-connecting-ip": "203.0.113.9" } });
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    // Even the right password is refused while the limit holds.
    const right = await call("POST", "/api/auth/sign-in/email", { email: "a@example.test", password: PASSWORD }, { headers: { "cf-connecting-ip": "203.0.113.9" } });
    expect(right.status).toBe(429);
    // Another address is unaffected.
    const elsewhere = await call("POST", "/api/auth/sign-in/email", { email: "a@example.test", password: PASSWORD }, { headers: { "cf-connecting-ip": "198.51.100.4" } });
    expect(elsewhere.status).toBe(200);
  });
});

describe("answering a browser on another website (CORS: the app uses bearer tokens, not cookies, so this is the browser-side protection)", () => {
  const request = (origin?: string) => new Request("https://api.test/api/auth/sign-in/email", { headers: origin ? { origin } : {} });
  it("lets the app read the sign-in token and send the device and invite headers", () => {
    const headers = corsHeaders(request(APP_ORIGIN), `${APP_ORIGIN},http://localhost:5173`);
    expect(headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(headers["access-control-expose-headers"]).toContain("set-auth-token");
    expect(headers["access-control-allow-headers"]).toMatch(/x-device-id/);
    expect(headers["access-control-allow-headers"]).toMatch(/x-invite-code/);
  });
  it("gives any other website nothing", () => {
    expect(corsHeaders(request("https://evil.example"), APP_ORIGIN)).toEqual({ vary: "origin" });
    expect(corsHeaders(request(), APP_ORIGIN)).toEqual({ vary: "origin" });
  });
});
