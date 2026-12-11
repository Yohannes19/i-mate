import type { Db } from "./env";
import { HttpError } from "./http";

/** Sync: the person's records, kept on the server under their account so a new phone (or a
 * phone whose browser data was cleared) can get them back. The server is a dumb, well-behaved
 * store: it checks the SHAPE of what it is sent and who is asking, never what the record means.
 * The app validates every record again before using it.
 *
 * Conflicts: if two phones changed the same record, the later change wins ("last write wins").
 * That is right for one person, and simple enough to reason about. */

/** The kinds of record that sync. Anything else is refused. */
export const SYNC_TABLES = ["expenses", "workouts", "sets", "settings", "reminders", "journal", "planDays", "subscriptions", "medications", "doseLogs"] as const;

export const MAX_PUSH_CHANGES = 200;
export const MAX_PULL = 500;
export const MAX_RECORD_CHARS = 20_000;
export const MAX_RECORDS_PER_ACCOUNT = 50_000;
export const MAX_SYNC_BODY_CHARS = 2_000_000;
const MAX_FUTURE_MS = 24 * 3600_000; // a clock a day ahead is a bug; a year ahead would win every conflict forever

export interface SyncChange {
  table: string;
  id: string;
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

export interface SyncRow extends SyncChange {
  seq: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function validateChanges(body: unknown, now: number): SyncChange[] {
  const list = isObject(body) ? body.changes : undefined;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_PUSH_CHANGES) {
    throw new HttpError(422, `Send between 1 and ${MAX_PUSH_CHANGES} changes.`);
  }
  return list.map((c, i) => {
    const bad = (why: string): never => {
      throw new HttpError(422, `Change #${i + 1}: ${why}`);
    };
    if (!isObject(c)) return bad("it isn't an object.");
    if (typeof c.table !== "string" || !(SYNC_TABLES as readonly string[]).includes(c.table)) return bad("unknown kind of record.");
    if (typeof c.id !== "string" || c.id.length < 1 || c.id.length > 120) return bad("the id is missing or too long.");
    if (!Number.isSafeInteger(c.updatedAt) || (c.updatedAt as number) < 1 || (c.updatedAt as number) > now + MAX_FUTURE_MS) return bad("the time isn't valid.");
    if (typeof c.deleted !== "boolean") return bad("say whether it is deleted.");
    if (c.deleted) return { table: c.table, id: c.id, updatedAt: c.updatedAt as number, deleted: true, data: null };
    if (!isObject(c.data)) return bad("the record is missing.");
    if (JSON.stringify(c.data).length > MAX_RECORD_CHARS) return bad("the record is too large.");
    return { table: c.table, id: c.id, updatedAt: c.updatedAt as number, deleted: false, data: c.data };
  });
}

/** Store changes. A change older than what the server already has for that record is ignored.
 * Returns how many were applied and where this account's counter now stands. */
export async function pushChanges(db: Db, userId: string, changes: SyncChange[]): Promise<{ applied: number; cursor: number }> {
  const known = await db
    .prepare("SELECT COUNT(*) AS n FROM sync_records WHERE user_id = ?")
    .bind(userId)
    .first<{ n: number }>();
  if ((known?.n ?? 0) + changes.length > MAX_RECORDS_PER_ACCOUNT) throw new HttpError(413, "This account has reached its storage limit.");

  const statements = changes.map((c) =>
    db
      .prepare(
        `INSERT INTO sync_records (user_id, tbl, id, data, deleted, updated_at, seq)
         VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM sync_records WHERE user_id = ?))
         ON CONFLICT (user_id, tbl, id) DO UPDATE SET
           data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, seq = excluded.seq
         WHERE excluded.updated_at >= sync_records.updated_at`,
      )
      .bind(userId, c.table, c.id, c.deleted ? null : JSON.stringify(c.data), c.deleted ? 1 : 0, c.updatedAt, userId),
  );
  const results = (await db.batch(statements)) as { meta: { changes: number } }[];
  const applied = results.reduce((n, r) => n + (r.meta.changes > 0 ? 1 : 0), 0);
  return { applied, cursor: await currentCursor(db, userId) };
}

export async function currentCursor(db: Db, userId: string): Promise<number> {
  const row = await db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM sync_records WHERE user_id = ?").bind(userId).first<{ seq: number }>();
  return row?.seq ?? 0;
}

/** Everything that changed after `since`, oldest first, at most MAX_PULL at a time. */
export async function pullChanges(db: Db, userId: string, since: number, limit = MAX_PULL): Promise<{ changes: SyncRow[]; cursor: number; more: boolean }> {
  const take = Math.min(Math.max(1, limit), MAX_PULL);
  const { results } = await db
    .prepare("SELECT tbl, id, data, deleted, updated_at, seq FROM sync_records WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?")
    .bind(userId, since, take + 1)
    .all<{ tbl: string; id: string; data: string | null; deleted: number; updated_at: number; seq: number }>();
  const more = results.length > take;
  const changes = results.slice(0, take).map((r) => ({
    table: r.tbl,
    id: r.id,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    data: r.deleted === 1 || r.data === null ? null : (JSON.parse(r.data) as Record<string, unknown>),
    seq: r.seq,
  }));
  return { changes, cursor: changes.length ? changes[changes.length - 1].seq : since, more };
}

/** Remove everything synced for this account (the person's right to take their data off the server). */
export async function deleteAll(db: Db, userId: string): Promise<number> {
  const result = await db.prepare("DELETE FROM sync_records WHERE user_id = ?").bind(userId).run();
  return result.meta.changes;
}

export function parseSince(value: string | null): number {
  const n = value === null || value === "" ? 0 : Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(422, "since must be a whole number, 0 or more.");
  return n;
}
