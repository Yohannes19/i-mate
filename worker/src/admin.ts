import type { Db, Env } from "./env";
import { HttpError } from "./http";

/** The owner's view of the server: how many accounts, who is active, who is using the AI.
 * Read-only, and only accounts and counts: expenses, workouts and journal text never
 * reach this server, so there is nothing of that kind to show. */

const DAY_MS = 24 * 3600_000;

/** True when `email` is listed in the ADMIN_EMAILS variable (comma separated, any case). */
export function isAdmin(env: Env, email: string): boolean {
  const list = (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 && list.includes(email.toLowerCase());
}

/** Anyone who isn't an admin gets the same 404 as an address that doesn't exist, so the
 * endpoint can't even be discovered by trying it. */
export function requireAdmin(env: Env, email: string): void {
  if (!isAdmin(env, email)) throw new HttpError(404, "Not found.");
}

export interface AdminStats {
  generatedAt: number;
  users: { total: number; newLast7Days: number; activeLast7Days: number };
  devices: { total: number; withNotifications: number };
  ai: {
    dailyLimit: number;
    callsToday: number;
    /** Calls per day (UTC), the last 7 days, oldest first. */
    last7Days: { day: string; calls: number; users: number }[];
    /** Today's heaviest users. */
    topToday: { email: string; calls: number }[];
  };
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export async function adminStats(env: Env, db: Db, now: number): Promise<AdminStats> {
  const since = now - 7 * DAY_MS;
  const today = dayOf(now);
  const firstDay = dayOf(now - 6 * DAY_MS);

  const [users, newUsers, active, devices, perDay, top] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM "user"').first<{ n: number }>(),
    // createdAt is ISO text, which sorts the same as time does.
    db.prepare('SELECT COUNT(*) AS n FROM "user" WHERE createdAt >= ?').bind(new Date(since).toISOString()).first<{ n: number }>(),
    db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM devices WHERE last_seen_at >= ?").bind(since).first<{ n: number }>(),
    db.prepare("SELECT COUNT(*) AS total, COUNT(push_endpoint) AS push FROM devices").first<{ total: number; push: number }>(),
    db
      .prepare("SELECT day, SUM(count) AS calls, COUNT(*) AS users FROM ai_usage WHERE day >= ? GROUP BY day ORDER BY day")
      .bind(firstDay)
      .all<{ day: string; calls: number; users: number }>(),
    db
      .prepare('SELECT u.email AS email, a.count AS calls FROM ai_usage a JOIN "user" u ON u.id = a.user_id WHERE a.day = ? ORDER BY a.count DESC, u.email LIMIT 10')
      .bind(today)
      .all<{ email: string; calls: number }>(),
  ]);

  const limit = Number(env.AI_DAILY_LIMIT) > 0 ? Number(env.AI_DAILY_LIMIT) : 100;
  return {
    generatedAt: now,
    users: { total: users?.n ?? 0, newLast7Days: newUsers?.n ?? 0, activeLast7Days: active?.n ?? 0 },
    devices: { total: devices?.total ?? 0, withNotifications: devices?.push ?? 0 },
    ai: {
      dailyLimit: limit,
      callsToday: perDay.results.find((r) => r.day === today)?.calls ?? 0,
      last7Days: perDay.results,
      topToday: top.results,
    },
  };
}
