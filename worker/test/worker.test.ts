import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticate, registerDevice, secretsMatch, sha256Hex } from "../src/auth";
import { handle } from "../src/index";
import { createVapidJwt, sendPush, type Vapid } from "../src/push";
import {
  claimInbox,
  deleteReminder,
  fireDue,
  MAX_REMINDERS_PER_DEVICE,
  purgeOldNotifications,
  upsertReminder,
  validateReminder,
} from "../src/reminders";
import type { Db } from "../src/env";
import { addDevice, addReminder, createTestDb, DAY, HOUR, makeEnv, NOW } from "./helpers";
import type { DatabaseSync } from "node:sqlite";

let db: Db;
let raw: DatabaseSync;
beforeEach(() => {
  ({ db, raw } = createTestDb());
});
afterEach(() => vi.unstubAllGlobals());

const count = (table: string) => (raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const reminder = (id = "reminder-1") =>
  raw.prepare("SELECT * FROM reminders WHERE id = ?").get(id) as { status: string; due_at: number } | undefined;

describe("pairing and authentication", () => {
  it("refuses a wrong pairing code and creates nothing", async () => {
    const { env } = await makeEnv(db);
    await expect(registerDevice(db, env, "guess", NOW)).rejects.toMatchObject({ status: 401 });
    await expect(registerDevice(db, env, undefined, NOW)).rejects.toMatchObject({ status: 401 });
    expect(count("devices")).toBe(0);
  });

  it("pairs with the right code, and stores only a hash of the token", async () => {
    const { env } = await makeEnv(db);
    const { deviceId, token } = await registerDevice(db, env, env.PAIRING_CODE, NOW);
    const stored = raw.prepare("SELECT token_hash FROM devices WHERE id = ?").get(deviceId) as { token_hash: string };
    expect(stored.token_hash).toBe(await sha256Hex(token));
    expect(stored.token_hash).not.toContain(token);
  });

  it("recognises a paired device by its token, and rejects everything else", async () => {
    const { env } = await makeEnv(db);
    const { deviceId, token } = await registerDevice(db, env, env.PAIRING_CODE, NOW);
    const req = (auth?: string) =>
      new Request("https://x.test/", { headers: auth ? { authorization: auth } : {} });
    expect((await authenticate(db, req(`Bearer ${token}`), NOW)).id).toBe(deviceId);
    await expect(authenticate(db, req(), NOW)).rejects.toMatchObject({ status: 401 });
    await expect(authenticate(db, req("Bearer nope"), NOW)).rejects.toMatchObject({ status: 401 });
    await expect(authenticate(db, req(`Basic ${token}`), NOW)).rejects.toMatchObject({ status: 401 });
  });

  it("compares secrets exactly", async () => {
    expect(await secretsMatch("abc", "abc")).toBe(true);
    expect(await secretsMatch("abc", "abd")).toBe(false);
    expect(await secretsMatch("abc", "abcd")).toBe(false);
    expect(await secretsMatch("", "x")).toBe(false);
  });
});

describe("validateReminder", () => {
  const good = { title: "Call mum", dueAt: NOW + HOUR, repeat: "none", timezone: "Europe/Berlin" };

  it("accepts a good reminder and tidies the title", () => {
    expect(validateReminder({ ...good, title: "  Call   mum " }, NOW)).toMatchObject({ title: "Call mum", repeat: "none", anchorDay: null });
  });
  it("needs a day of the month for monthly repeats", () => {
    expect(validateReminder({ ...good, repeat: "monthly", anchorDay: 31 }, NOW).anchorDay).toBe(31);
    expect(() => validateReminder({ ...good, repeat: "monthly" }, NOW)).toThrow(/day of the month/);
    expect(() => validateReminder({ ...good, repeat: "monthly", anchorDay: 32 }, NOW)).toThrow(/day of the month/);
  });
  it.each([
    ["no title", { title: "  " }, /title/],
    ["a long title", { title: "x".repeat(121) }, /title/],
    ["a non-number time", { dueAt: "tomorrow" }, /when/],
    ["a fractional time", { dueAt: 1.5 }, /when/],
    ["a time 20 years away", { dueAt: NOW + 20 * 365 * DAY }, /too far/],
    ["an unknown repeat", { repeat: "hourly" }, /often/],
    ["a made-up time zone", { timezone: "Mars/Olympus" }, /time zone/],
  ])("rejects %s", (_name, over, message) => {
    expect(() => validateReminder({ ...good, ...over }, NOW)).toThrow(message);
  });
});

describe("storing reminders", () => {
  const input = { title: "Take vitamins", dueAt: NOW + HOUR, repeat: "none" as const, anchorDay: null, timezone: "Europe/Berlin" };

  it("creates, then updates, and an update schedules it again", async () => {
    await addDevice(db);
    await upsertReminder(db, "device-1", "reminder-1", input, NOW);
    expect(reminder()).toMatchObject({ status: "scheduled", due_at: NOW + HOUR });
    raw.prepare("UPDATE reminders SET status = 'fired'").run();
    await upsertReminder(db, "device-1", "reminder-1", { ...input, dueAt: NOW + 2 * HOUR }, NOW);
    expect(reminder()).toMatchObject({ status: "scheduled", due_at: NOW + 2 * HOUR });
    expect(count("reminders")).toBe(1);
  });

  it("never lets one device overwrite or delete another's reminder", async () => {
    await addDevice(db, "device-1");
    await addDevice(db, "device-2");
    await upsertReminder(db, "device-1", "reminder-1", input, NOW);
    await expect(upsertReminder(db, "device-2", "reminder-1", { ...input, title: "Hijack" }, NOW)).rejects.toMatchObject({ status: 404 });
    await deleteReminder(db, "device-2", "reminder-1");
    expect((raw.prepare("SELECT title FROM reminders").get() as { title: string }).title).toBe("Take vitamins");
  });

  it("caps reminders per device, but still lets existing ones be edited", async () => {
    await addDevice(db);
    const insert = raw.prepare(
      "INSERT INTO reminders (id, device_id, title, due_at, repeat, timezone, status, updated_at) VALUES (?, 'device-1', 't', 1, 'none', 'UTC', 'scheduled', 1)",
    );
    for (let i = 0; i < MAX_REMINDERS_PER_DEVICE; i++) insert.run(`reminder-${String(i).padStart(4, "0")}`);
    await expect(upsertReminder(db, "device-1", "one-too-many", input, NOW)).rejects.toMatchObject({ status: 409 });
    await expect(upsertReminder(db, "device-1", "reminder-0001", input, NOW)).resolves.toBeUndefined();
  });

  it("deleting is idempotent (a phone may retry)", async () => {
    await addDevice(db);
    await upsertReminder(db, "device-1", "reminder-1", input, NOW);
    await deleteReminder(db, "device-1", "reminder-1");
    await deleteReminder(db, "device-1", "reminder-1");
    expect(count("reminders")).toBe(0);
  });

  it("deleting a device removes its reminders and notifications", async () => {
    await addDevice(db);
    await addReminder(db);
    raw.prepare("DELETE FROM devices").run();
    expect(count("reminders")).toBe(0);
  });
});

describe("firing due reminders", () => {
  const sender = () => vi.fn(async (_endpoint: string) => "sent" as const);

  it("does nothing when nothing is due", async () => {
    await addDevice(db);
    await addReminder(db, { due: NOW + HOUR });
    const send = sender();
    expect(await fireDue(db, NOW, send)).toMatchObject({ fired: 0, pushed: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(count("notifications")).toBe(0);
  });

  it("fires a one-off reminder once: notification made, marked fired, phone woken", async () => {
    await addDevice(db);
    await addReminder(db);
    const send = sender();
    expect(await fireDue(db, NOW, send)).toEqual({ fired: 1, pushed: 1, gone: 0, failed: 0 });
    expect(send).toHaveBeenCalledWith("https://push.example.test/abc");
    expect(reminder()?.status).toBe("fired");
    expect(count("notifications")).toBe(1);
    // A second run finds nothing: it never fires twice.
    expect(await fireDue(db, NOW + 60_000, send)).toMatchObject({ fired: 0 });
    expect(count("notifications")).toBe(1);
  });

  it("cannot create a duplicate notification even if the same moment is processed again", async () => {
    await addDevice(db);
    await addReminder(db);
    await fireDue(db, NOW, sender());
    raw.prepare("UPDATE reminders SET status = 'scheduled'").run(); // as if the update was lost
    await fireDue(db, NOW, sender());
    expect(count("notifications")).toBe(1);
  });

  it("moves a repeating reminder to its next time instead of finishing it", async () => {
    await addDevice(db);
    await addReminder(db, { repeat: "daily", due: NOW - 60_000 });
    await fireDue(db, NOW, sender());
    const after = reminder()!;
    expect(after.status).toBe("scheduled");
    expect(after.due_at).toBeGreaterThan(NOW);
    expect(after.due_at - (NOW - 60_000)).toBeGreaterThanOrEqual(23 * HOUR);
  });

  it("after downtime, a daily reminder fires once and jumps to the next FUTURE time (no burst)", async () => {
    await addDevice(db);
    await addReminder(db, { repeat: "daily", due: NOW - 5 * DAY });
    const result = await fireDue(db, NOW, sender());
    expect(result.fired).toBe(1);
    expect(count("notifications")).toBe(1);
    expect(reminder()!.due_at).toBeGreaterThan(NOW);
    expect(reminder()!.due_at).toBeLessThanOrEqual(NOW + DAY);
  });

  it("wakes each phone only once, however many reminders are due", async () => {
    await addDevice(db);
    await addReminder(db, { id: "reminder-1" });
    await addReminder(db, { id: "reminder-2", title: "Second" });
    const send = sender();
    await fireDue(db, NOW, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(count("notifications")).toBe(2);
  });

  it("forgets a dead push address (410) but keeps the message waiting", async () => {
    await addDevice(db);
    await addReminder(db);
    const result = await fireDue(db, NOW, async () => "gone");
    expect(result).toMatchObject({ fired: 1, gone: 1 });
    expect((raw.prepare("SELECT push_endpoint FROM devices").get() as { push_endpoint: string | null }).push_endpoint).toBeNull();
    expect(count("notifications")).toBe(1);
  });

  it("a failed push loses nothing: the address stays and the message waits", async () => {
    await addDevice(db);
    await addReminder(db);
    const result = await fireDue(db, NOW, async () => "failed");
    expect(result).toMatchObject({ fired: 1, failed: 1 });
    expect((raw.prepare("SELECT push_endpoint FROM devices").get() as { push_endpoint: string | null }).push_endpoint).not.toBeNull();
    expect((await claimInbox(db, "device-1", NOW)).map((i) => i.title)).toEqual(["Take vitamins"]);
  });

  it("a device with no push address still gets the message waiting for when the app opens", async () => {
    await addDevice(db, "device-1", null);
    await addReminder(db);
    const send = sender();
    await fireDue(db, NOW, send);
    expect(send).not.toHaveBeenCalled();
    expect(count("notifications")).toBe(1);
  });
});

describe("the inbox", () => {
  it("hands each message over exactly once", async () => {
    await addDevice(db);
    await addReminder(db, { id: "reminder-1", title: "First", due: NOW - 2 * 60_000 });
    await addReminder(db, { id: "reminder-2", title: "Second", due: NOW - 60_000 });
    await fireDue(db, NOW, async () => "sent");
    const first = await claimInbox(db, "device-1", NOW + 1000);
    expect(first).toHaveLength(2);
    expect(await claimInbox(db, "device-1", NOW + 2000)).toEqual([]);
  });

  it("only ever shows a device its own messages", async () => {
    await addDevice(db, "device-1");
    await addDevice(db, "device-2", null);
    await addReminder(db, { device: "device-2", title: "Private" });
    await fireDue(db, NOW, async () => "sent");
    expect(await claimInbox(db, "device-1", NOW)).toEqual([]);
    expect((await claimInbox(db, "device-2", NOW))[0].title).toBe("Private");
  });

  it("clears out old delivered messages but keeps undelivered ones", async () => {
    await addDevice(db);
    await addReminder(db, { id: "a" });
    await addReminder(db, { id: "b", title: "Still waiting", due: NOW - 30_000 });
    await fireDue(db, NOW, async () => "sent");
    raw.prepare("UPDATE notifications SET delivered_at = ? WHERE reminder_id = 'a'").run(NOW - 8 * DAY);
    await purgeOldNotifications(db, NOW);
    expect((raw.prepare("SELECT reminder_id FROM notifications").all() as { reminder_id: string }[]).map((r) => r.reminder_id)).toEqual(["b"]);
  });
});

describe("push (VAPID)", () => {
  let vapid: Vapid;
  let verifyKey: CryptoKey;
  beforeEach(async () => {
    const { env, keys } = await makeEnv(db);
    vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: env.VAPID_PRIVATE_JWK, subject: env.VAPID_SUBJECT };
    verifyKey = keys.verifyKey;
  });

  const decode = (part: string) => JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));

  it("signs a token the push service can verify", async () => {
    const jwt = await createVapidJwt("https://push.example.test", vapid, NOW);
    const [header, claims, signature] = jwt.split(".");
    expect(decode(header)).toEqual({ typ: "JWT", alg: "ES256" });
    expect(decode(claims)).toEqual({ aud: "https://push.example.test", exp: Math.floor(NOW / 1000) + 12 * 3600, sub: "https://example.test" });
    const bytes = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, bytes, new TextEncoder().encode(`${header}.${claims}`));
    expect(ok).toBe(true);
  });

  it("sends an empty, authorised, time-limited wake-up", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 201 }));
    expect(await sendPush("https://push.example.test/abc", vapid, NOW, fetchFn)).toBe("sent");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe("https://push.example.test/abc");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined(); // NO message text goes through the push service
    expect(headers.authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    expect(headers.authorization).toContain(`k=${vapid.publicKey}`);
    expect(headers.ttl).toBe("3600");
    expect(headers.urgency).toBe("high");
  });

  it.each([[404], [410]])("reports a %i as a subscription that is gone", async (status) => {
    expect(await sendPush("https://p.test/x", vapid, NOW, async () => new Response(null, { status }))).toBe("gone");
  });
  it("reports other errors and network failures as a failure, not as gone", async () => {
    expect(await sendPush("https://p.test/x", vapid, NOW, async () => new Response(null, { status: 500 }))).toBe("failed");
    expect(await sendPush("https://p.test/x", vapid, NOW, async () => { throw new Error("offline"); })).toBe("failed");
  });
  it("treats an address that is not a URL as gone", async () => {
    expect(await sendPush("not a url", vapid, NOW, vi.fn())).toBe("gone");
  });
});

describe("the HTTP API", () => {
  async function call(env: Awaited<ReturnType<typeof makeEnv>>["env"], method: string, path: string, body?: unknown, token?: string, origin?: string) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (origin) headers.origin = origin;
    return handle(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, NOW);
  }

  it("serves the public key without a login (the phone needs it to subscribe)", async () => {
    const { env } = await makeEnv(db);
    const res = await call(env, "GET", "/v1/config");
    expect(await res.json()).toEqual({ vapidPublicKey: env.VAPID_PUBLIC_KEY });
  });

  it("requires a paired device for everything else", async () => {
    const { env } = await makeEnv(db);
    for (const [method, path] of [["PUT", "/v1/reminders/abcdefgh"], ["POST", "/v1/inbox/claim"], ["POST", "/v1/test-push"], ["PUT", "/v1/push-subscription"]]) {
      await expect(call(env, method, path, {})).rejects.toMatchObject({ status: 401 });
    }
  });

  it("walks the whole flow: pair, subscribe, add a reminder, fire it, collect it", async () => {
    const { env } = await makeEnv(db);
    const paired = await (await call(env, "POST", "/v1/register", { pairingCode: env.PAIRING_CODE })).json() as { token: string };
    const t = paired.token;
    await call(env, "PUT", "/v1/push-subscription", { endpoint: "https://push.example.test/abc" }, t);
    await call(env, "PUT", "/v1/reminders/reminder-abc", { title: "Stretch", dueAt: NOW - 1000, repeat: "none", timezone: "Europe/Berlin" }, t);
    await fireDue(db, NOW, async () => "sent");
    const inbox = await (await call(env, "POST", "/v1/inbox/claim", undefined, t)).json() as { items: { title: string }[] };
    expect(inbox.items.map((i) => i.title)).toEqual(["Stretch"]);
    expect((await (await call(env, "POST", "/v1/inbox/claim", undefined, t)).json() as { items: unknown[] }).items).toEqual([]);
  });

  it("rejects an invalid push address and an invalid reminder with a clear message", async () => {
    const { env } = await makeEnv(db);
    const { token } = await (await call(env, "POST", "/v1/register", { pairingCode: env.PAIRING_CODE })).json() as { token: string };
    await expect(call(env, "PUT", "/v1/push-subscription", { endpoint: "http://insecure.test" }, token)).rejects.toMatchObject({ status: 422 });
    await expect(call(env, "PUT", "/v1/reminders/abcdefgh", { title: "" }, token)).rejects.toMatchObject({ status: 422 });
    await expect(call(env, "PUT", "/v1/reminders/../etc", { title: "x" }, token)).rejects.toMatchObject({ status: 404 });
  });

  it("test-push needs a push address first, and sends a real wake-up when it has one", async () => {
    const { env } = await makeEnv(db);
    const { token } = await (await call(env, "POST", "/v1/register", { pairingCode: env.PAIRING_CODE })).json() as { token: string };
    await expect(call(env, "POST", "/v1/test-push", undefined, token)).rejects.toMatchObject({ status: 409 });

    await call(env, "PUT", "/v1/push-subscription", { endpoint: "https://push.example.test/abc" }, token);
    const fetchSpy = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchSpy);
    expect(await (await call(env, "POST", "/v1/test-push", undefined, token)).json()).toEqual({ result: "sent" });
    expect(fetchSpy).toHaveBeenCalledOnce();
    const inbox = await (await call(env, "POST", "/v1/inbox/claim", undefined, token)).json() as { items: { title: string }[] };
    expect(inbox.items[0].title).toMatch(/Test/);
  });

  it("an expired push permission is reported so the app can ask again", async () => {
    const { env } = await makeEnv(db);
    const { token } = await (await call(env, "POST", "/v1/register", { pairingCode: env.PAIRING_CODE })).json() as { token: string };
    await call(env, "PUT", "/v1/push-subscription", { endpoint: "https://push.example.test/abc" }, token);
    vi.stubGlobal("fetch", async () => new Response(null, { status: 410 }));
    await expect(call(env, "POST", "/v1/test-push", undefined, token)).rejects.toMatchObject({ status: 410 });
    expect((raw.prepare("SELECT push_endpoint FROM devices").get() as { push_endpoint: string | null }).push_endpoint).toBeNull();
  });
});
