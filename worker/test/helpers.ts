import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { bytesToBase64Url } from "../src/auth";
import type { Db, Env, Statement } from "../src/env";

/** A real SQLite database (the engine D1 is built on), in memory, with the REAL
 * migration applied, behind the same small interface the server code uses. */
export function createTestDb(): { db: Db; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON");
  // Every real migration, in order, exactly as Cloudflare would apply them.
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    raw.exec(readFileSync(new URL(file, dir), "utf8"));
  }

  const statement = (sql: string, values: unknown[] = []): Statement => ({
    bind: (...next) => statement(sql, next),
    run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...(values as never[])).changes) } }),
    first: async <T>() => (raw.prepare(sql).get(...(values as never[])) as T | undefined) ?? null,
    all: async <T>() => ({ results: raw.prepare(sql).all(...(values as never[])) as T[] }),
  });

  const db: Db = {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      raw.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        raw.exec("COMMIT");
        return out;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { db, raw };
}

export interface Keys {
  publicKey: string;
  privateJwk: string;
  verifyKey: CryptoKey;
}

export async function makeVapidKeys(): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { publicKey: bytesToBase64Url(raw), privateJwk: JSON.stringify(jwk), verifyKey: pair.publicKey };
}

export async function makeEnv(db: Db, over: Partial<Env> = {}): Promise<{ env: Env; keys: Keys }> {
  const keys = await makeVapidKeys();
  return {
    keys,
    env: {
      DB: db,
      PAIRING_CODE: "correct-horse-battery-staple",
      BETTER_AUTH_SECRET: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(36))),
      AUTH_URL: "https://api.test",
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_JWK: keys.privateJwk,
      VAPID_SUBJECT: "https://example.test",
      ALLOWED_ORIGINS: "https://app.example.test,http://localhost:5173",
      ...over,
    },
  };
}

export const NOW = Date.parse("2026-12-03T10:00:00Z");
export const HOUR = 3600_000;
export const DAY = 24 * HOUR;

/** A user row (what Better Auth would create) so a device has someone to belong to. */
export async function addUser(db: Db, id = "user-1") {
  const when = new Date(NOW).toISOString();
  await db
    .prepare('INSERT OR IGNORE INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)')
    .bind(id, id, `${id}@example.test`, when, when)
    .run();
}

export async function addDevice(db: Db, id = "device-1", endpoint: string | null = "https://push.example.test/abc", userId = "user-1") {
  await addUser(db, userId);
  await db
    .prepare("INSERT INTO devices (id, user_id, push_endpoint, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, userId, endpoint, NOW)
    .run();
}

export async function addReminder(
  db: Db,
  over: Partial<{ id: string; device: string; title: string; due: number; repeat: string; tz: string; anchor: number | null }> = {},
) {
  await db
    .prepare(
      `INSERT INTO reminders (id, device_id, title, due_at, repeat, anchor_day, timezone, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`,
    )
    .bind(
      over.id ?? "reminder-1",
      over.device ?? "device-1",
      over.title ?? "Take vitamins",
      over.due ?? NOW - 60_000,
      over.repeat ?? "none",
      over.anchor ?? null,
      over.tz ?? "Europe/Berlin",
      NOW - HOUR,
    )
    .run();
}

// --- Real accounts, through the real Better Auth ----------------------------------

import { handle } from "../src/index";

export const APP_ORIGIN = "https://app.example.test";
export const PASSWORD = "a long enough password";

export interface Creds {
  token?: string;
  deviceId?: string;
  headers?: Record<string, string>;
}

/** Make requests to the Worker exactly as the app does, against `raw` (the same SQLite
 * the rest of the test sees). */
export function makeCall(env: Env, raw: DatabaseSync, deps: Record<string, unknown> = {}) {
  return (method: string, path: string, body?: unknown, creds: Creds = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json", origin: APP_ORIGIN, ...creds.headers };
    if (creds.token) headers.authorization = `Bearer ${creds.token}`;
    if (creds.deviceId) headers["x-device-id"] = creds.deviceId;
    return handle(new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, NOW, { authDatabase: raw, ...deps });
  };
}

export type Call = ReturnType<typeof makeCall>;

/** Create an account (with the invite code) and return its bearer token. */
export async function signUp(call: Call, env: Env, email = "owner@example.test", password = PASSWORD) {
  const res = await call("POST", "/api/auth/sign-up/email", { name: "Owner", email, password }, { headers: { "x-invite-code": env.PAIRING_CODE } });
  const token = res.headers.get("set-auth-token");
  if (!res.ok || !token) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
  return token;
}

/** An account plus a registered device: what a signed-in phone has. */
export async function signedInDevice(call: Call, env: Env, email?: string) {
  const token = await signUp(call, env, email);
  const { deviceId } = (await (await call("POST", "/v1/devices", undefined, { token })).json()) as { deviceId: string };
  return { token, deviceId, creds: { token, deviceId } as Creds };
}
