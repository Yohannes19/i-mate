import { betterAuth, type BetterAuthOptions } from "better-auth";
import { bearer } from "better-auth/plugins";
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

// --- Accounts (Better Auth) -----------------------------------------------------

export const MIN_PASSWORD_LENGTH = 10;
/** Signed in for 90 days, renewed whenever the app is used. A phone that is simply left
 * alone (a push still has to reach it) shouldn't ask for a password every week. */
export const SESSION_DAYS = 90;

/** Better Auth, set up for one job: email-and-password accounts whose sessions are carried
 * as a bearer token (the app and the service worker send `Authorization: Bearer ...`).
 * `database` is the D1 binding in production, or a SQLite handle in tests. */
export function createAuth(database: BetterAuthOptions["database"], env: Env) {
  return betterAuth({
    database,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.AUTH_URL,
    // The browser origins allowed to call the sign-in endpoints (the app's own address).
    trustedOrigins: env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean),
    emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH, maxPasswordLength: 128 },
    session: { expiresIn: 60 * 60 * 24 * SESSION_DAYS, updateAge: 60 * 60 * 24 },
    // A Worker has no memory between requests, so attempts are counted in the database.
    // It is OFF by default outside "production", so it is switched on explicitly.
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 10,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 3600, max: 5 },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    plugins: [bearer()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

// One Auth per database binding: building it is not free, and the binding is the same on every request.
const cache = new WeakMap<object, Auth>();
export function authFor(database: BetterAuthOptions["database"], env: Env): Auth {
  const key = database as object;
  let auth = cache.get(key);
  if (!auth) {
    auth = createAuth(database, env);
    cache.set(key, auth);
  }
  return auth;
}

/** Creating an account needs the invite code, so only people you chose can sign up
 * (unless SIGNUP_MODE is "open"). Checked before Better Auth sees the request. */
export async function checkInvite(env: Env, request: Request): Promise<void> {
  if (env.SIGNUP_MODE === "open") return;
  const code = request.headers.get("x-invite-code") ?? "";
  if (!(await secretsMatch(code, env.PAIRING_CODE))) throw new HttpError(403, "That invite code isn't right.");
}

export interface Caller {
  userId: string;
  email: string;
}

/** Who is calling? Better Auth reads the bearer token and finds the session. */
export async function getCaller(auth: Auth, request: Request): Promise<Caller> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) throw new HttpError(401, "Sign in again.");
  return { userId: session.user.id, email: session.user.email };
}

// --- Devices: one per signed-in phone or browser --------------------------------

export interface Device {
  id: string;
  push_endpoint: string | null;
}

export async function createDevice(db: Db, userId: string, now: number): Promise<{ deviceId: string }> {
  const deviceId = crypto.randomUUID();
  await db
    .prepare("INSERT INTO devices (id, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)")
    .bind(deviceId, userId, now, now)
    .run();
  return { deviceId };
}

/** The device named by the `x-device-id` header, but ONLY if it belongs to this user:
 * knowing another person's device id gets you nothing. */
export async function requireDevice(db: Db, userId: string, request: Request, now: number): Promise<Device> {
  const id = request.headers.get("x-device-id") ?? "";
  const device = id
    ? await db.prepare("SELECT id, push_endpoint FROM devices WHERE id = ? AND user_id = ?").bind(id, userId).first<Device>()
    : null;
  if (!device) throw new HttpError(401, "This device isn't registered. Sign in again.");
  await db.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").bind(now, device.id).run();
  return device;
}

export async function deleteDevice(db: Db, userId: string, deviceId: string): Promise<void> {
  await db.prepare("DELETE FROM devices WHERE id = ? AND user_id = ?").bind(deviceId, userId).run();
}
