import type { Db, Env } from "./env";
import { HttpError } from "./http";

const encoder = new TextEncoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compare two secrets without leaking, through timing, how much of them matched:
 * hash both to the same length, then look at every byte whatever the result. */
export async function secretsMatch(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return difference === 0;
}

export interface Device {
  id: string;
  push_endpoint: string | null;
}

/** Pair a new device: the right code gets a fresh token, shown ONCE. Only its hash
 * is stored. */
export async function registerDevice(
  db: Db,
  env: Pick<Env, "PAIRING_CODE">,
  code: unknown,
  now: number,
): Promise<{ deviceId: string; token: string }> {
  if (typeof code !== "string" || !(await secretsMatch(code, env.PAIRING_CODE))) {
    throw new HttpError(401, "That pairing code isn't right.");
  }
  const deviceId = crypto.randomUUID();
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  await db
    .prepare("INSERT INTO devices (id, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)")
    .bind(deviceId, await sha256Hex(token), now, now)
    .run();
  return { deviceId, token };
}

/** Who is calling? Look the bearer token up by its hash. */
export async function authenticate(db: Db, request: Request, now: number): Promise<Device> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer (\S+)$/.exec(header);
  if (!match) throw new HttpError(401, "Sign in again: this device isn't paired.");
  const device = await db
    .prepare("SELECT id, push_endpoint FROM devices WHERE token_hash = ?")
    .bind(await sha256Hex(match[1]))
    .first<Device>();
  if (!device) throw new HttpError(401, "Sign in again: this device isn't paired.");
  await db.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").bind(now, device.id).run();
  return device;
}
