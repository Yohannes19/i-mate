import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { isAdmin } from "../src/admin";
import type { Db } from "../src/env";
import { createTestDb, DAY, makeCall, makeEnv, NOW, signedInDevice } from "./helpers";

let db: Db;
let raw: DatabaseSync;
beforeEach(() => {
  ({ db, raw } = createTestDb());
});

const OWNER = "owner@example.test";
const setup = async (over = {}) => {
  const { env } = await makeEnv(db, { ADMIN_EMAILS: OWNER, ...over });
  return { env, call: makeCall(env, raw) };
};
const today = new Date(NOW).toISOString().slice(0, 10);

describe("who counts as an admin", () => {
  it("matches listed emails in any case, and nobody when the list is empty", async () => {
    const { env } = await makeEnv(db);
    expect(isAdmin({ ...env, ADMIN_EMAILS: " A@x.test , b@x.test" }, "a@X.test")).toBe(true);
    expect(isAdmin({ ...env, ADMIN_EMAILS: "a@x.test" }, "c@x.test")).toBe(false);
    expect(isAdmin({ ...env, ADMIN_EMAILS: "" }, "")).toBe(false);
    expect(isAdmin({ ...env, ADMIN_EMAILS: undefined }, "a@x.test")).toBe(false);
  });
});

describe("GET /v1/admin/stats", () => {
  it("needs a signed-in user", async () => {
    const { call } = await setup();
    await expect(call("GET", "/v1/admin/stats")).rejects.toMatchObject({ status: 401 });
  });

  it("is a plain 404 for a user who is not an admin (and for everyone when ADMIN_EMAILS is unset)", async () => {
    const { env, call } = await setup();
    const { creds } = await signedInDevice(call, env, "someone@example.test");
    await expect(call("GET", "/v1/admin/stats", undefined, creds)).rejects.toMatchObject({ status: 404 });

    const { env: bare } = await makeEnv(db);
    const bareCall = makeCall(bare, raw);
    const { creds: ownerCreds } = await signedInDevice(bareCall, bare, OWNER);
    await expect(bareCall("GET", "/v1/admin/stats", undefined, ownerCreds)).rejects.toMatchObject({ status: 404 });
  });

  it("counts accounts, activity, devices and AI use for an admin", async () => {
    const { env, call } = await setup({ AI_DAILY_LIMIT: "50" });
    const owner = await signedInDevice(call, env, OWNER);
    const other = await signedInDevice(call, env, "friend@example.test");
    // The friend's device was last seen 10 days ago; the owner's just now.
    raw.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").run(NOW - 10 * DAY, other.deviceId);
    raw.prepare("UPDATE devices SET push_endpoint = 'https://push.example.test/x' WHERE id = ?").run(owner.deviceId);
    const user = (email: string) => (raw.prepare('SELECT id FROM "user" WHERE email = ?').get(email) as { id: string }).id;
    const usage = raw.prepare("INSERT INTO ai_usage (user_id, day, count) VALUES (?, ?, ?)");
    usage.run(user(OWNER), today, 7);
    usage.run(user("friend@example.test"), today, 3);
    usage.run(user(OWNER), new Date(NOW - 2 * DAY).toISOString().slice(0, 10), 4);
    usage.run(user(OWNER), new Date(NOW - 20 * DAY).toISOString().slice(0, 10), 99); // too old to show

    const res = await call("GET", "/v1/admin/stats", undefined, owner.creds);
    expect(res.status).toBe(200);
    const stats = await res.json();
    expect(stats.users).toEqual({ total: 2, newLast7Days: 2, activeLast7Days: 1 });
    expect(stats.devices).toEqual({ total: 2, withNotifications: 1 });
    expect(stats.ai.dailyLimit).toBe(50);
    expect(stats.ai.callsToday).toBe(10);
    expect(stats.ai.last7Days.map((d: { calls: number }) => d.calls)).toEqual([4, 10]);
    expect(stats.ai.topToday).toEqual([
      { email: OWNER, calls: 7 },
      { email: "friend@example.test", calls: 3 },
    ]);
  });

  it("never includes passwords, tokens or anything a person wrote", async () => {
    const { env, call } = await setup();
    const owner = await signedInDevice(call, env, OWNER);
    const text = await (await call("GET", "/v1/admin/stats", undefined, owner.creds)).text();
    expect(text).not.toMatch(/password|token|title|session/i);
  });
});
