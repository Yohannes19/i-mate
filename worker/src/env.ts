/** The few Cloudflare types this code needs, written out by hand. Keeping them
 * minimal means the logic can run in plain tests (against real SQLite) as well as
 * on Cloudflare. D1's real database object satisfies `Db`. */

export interface Statement {
  bind(...values: unknown[]): Statement;
  run(): Promise<{ meta: { changes: number } }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface Db {
  prepare(sql: string): Statement;
  /** Runs all statements as ONE transaction: all succeed or none do. */
  batch(statements: Statement[]): Promise<unknown[]>;
}

export interface Env {
  DB: Db;
  /** Secret: the invite code needed to create an account (so strangers can't sign up and
   * use your server). Keep it private; share it only with people you want to let in. */
  PAIRING_CODE: string;
  /** Secret (32+ random characters): signs sessions. Created by scripts/make-auth-secret.mjs. */
  BETTER_AUTH_SECRET: string;
  /** The public address of this Worker, e.g. https://personalos-api.example.workers.dev. */
  AUTH_URL: string;
  /** Set to "open" to let anyone create an account without the invite code. Off by default. */
  SIGNUP_MODE?: string;
  /** Public VAPID key (base64url), safe to share: the phone needs it to subscribe. */
  VAPID_PUBLIC_KEY: string;
  /** Secret: the matching private key, as a JWK (JSON). */
  VAPID_PRIVATE_JWK: string;
  /** Who is sending (RFC 8292 "sub"): a website address or mailto. */
  VAPID_SUBJECT: string;
  /** Comma-separated website addresses allowed to call this API from a browser. */
  ALLOWED_ORIGINS: string;
  /** Secret, optional: turns on the cloud AI. Without it the endpoint says it isn't set up. */
  GEMINI_API_KEY?: string;
  /** Comma-separated emails allowed to see /v1/admin/stats. Empty or unset: nobody can. */
  ADMIN_EMAILS?: string;
  /** Which Gemini model answers. Defaults in ai.ts. */
  AI_MODEL?: string;
  /** Questions per device per day (UTC). Defaults in ai.ts. */
  AI_DAILY_LIMIT?: string;
}

export interface ScheduledController {
  scheduledTime: number;
}
export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
