import { isValidTimeZone, nextOccurrence, type Repeat } from "../../src/core/zoned";
import type { Db } from "./env";
import { HttpError } from "./http";
import type { PushResult } from "./push";

export const TITLE_MAX = 120;
export const MAX_REMINDERS_PER_DEVICE = 500;
const REPEATS: readonly Repeat[] = ["none", "daily", "weekly", "monthly"];
const ID = /^[A-Za-z0-9_-]{8,64}$/;
/** A reminder further out than this is almost certainly a typo. */
const MAX_FUTURE_MS = 10 * 365 * 24 * 3600_000;

export interface ReminderInput {
  title: string;
  dueAt: number;
  repeat: Repeat;
  anchorDay: number | null;
  timezone: string;
}

export function validateId(id: string): string {
  if (!ID.test(id)) throw new HttpError(422, "That reminder id isn't valid.");
  return id;
}

/** Check a request body completely, and say what is wrong. */
export function validateReminder(raw: unknown, now: number): ReminderInput {
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ") : "";
  if (!title) throw new HttpError(422, "Give the reminder a title.");
  if (title.length > TITLE_MAX) throw new HttpError(422, `Keep the title under ${TITLE_MAX} characters.`);

  const dueAt = body.dueAt;
  if (typeof dueAt !== "number" || !Number.isSafeInteger(dueAt) || dueAt < 0) {
    throw new HttpError(422, "Choose when to be reminded.");
  }
  if (dueAt > now + MAX_FUTURE_MS) throw new HttpError(422, "That date is too far away.");

  const repeat = body.repeat;
  if (typeof repeat !== "string" || !(REPEATS as readonly string[]).includes(repeat)) {
    throw new HttpError(422, "Choose how often to repeat.");
  }
  const timezone = body.timezone;
  if (typeof timezone !== "string" || !isValidTimeZone(timezone)) {
    throw new HttpError(422, "That time zone isn't recognised.");
  }
  let anchorDay: number | null = null;
  if (repeat === "monthly") {
    const day = body.anchorDay;
    if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 31) {
      throw new HttpError(422, "Monthly reminders need a day of the month.");
    }
    anchorDay = day;
  }
  return { title, dueAt, repeat: repeat as Repeat, anchorDay, timezone };
}

export async function upsertReminder(
  db: Db,
  deviceId: string,
  id: string,
  input: ReminderInput,
  now: number,
): Promise<void> {
  const existing = await db
    .prepare("SELECT device_id FROM reminders WHERE id = ?")
    .bind(id)
    .first<{ device_id: string }>();
  if (existing && existing.device_id !== deviceId) {
    // Don't confirm that the id exists for someone else.
    throw new HttpError(404, "That reminder doesn't exist.");
  }
  if (!existing) {
    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM reminders WHERE device_id = ?")
      .bind(deviceId)
      .first<{ n: number }>();
    if ((count?.n ?? 0) >= MAX_REMINDERS_PER_DEVICE) {
      throw new HttpError(409, `You can have up to ${MAX_REMINDERS_PER_DEVICE} reminders.`);
    }
  }
  await db
    .prepare(
      `INSERT INTO reminders (id, device_id, title, due_at, repeat, anchor_day, timezone, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)
       ON CONFLICT (id) DO UPDATE SET
         title = excluded.title, due_at = excluded.due_at, repeat = excluded.repeat,
         anchor_day = excluded.anchor_day, timezone = excluded.timezone,
         status = 'scheduled', updated_at = excluded.updated_at
       WHERE reminders.device_id = excluded.device_id`,
    )
    .bind(id, deviceId, input.title, input.dueAt, input.repeat, input.anchorDay, input.timezone, now)
    .run();
}

/** Deleting something that is already gone is fine (the phone may be retrying). */
export async function deleteReminder(db: Db, deviceId: string, id: string): Promise<void> {
  await db.prepare("DELETE FROM reminders WHERE id = ? AND device_id = ?").bind(id, deviceId).run();
}

interface DueRow {
  id: string;
  device_id: string;
  title: string;
  due_at: number;
  repeat: Repeat;
  anchor_day: number | null;
  timezone: string;
  push_endpoint: string | null;
}

export interface FireSummary {
  fired: number;
  pushed: number;
  gone: number;
  failed: number;
}

/** The once-a-minute job: turn every due reminder into a notification, move
 * repeating ones to their next time, then wake each affected phone once.
 *
 * Order matters for safety: the database is updated BEFORE any push is sent, so a
 * failed push never loses a reminder (the text waits in the inbox), and the
 * notification id is derived from the reminder and its time, so running the job
 * twice can never create a duplicate. */
export async function fireDue(
  db: Db,
  now: number,
  send: (endpoint: string) => Promise<PushResult>,
  limit = 100,
): Promise<FireSummary> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.device_id, r.title, r.due_at, r.repeat, r.anchor_day, r.timezone, d.push_endpoint
         FROM reminders r JOIN devices d ON d.id = r.device_id
        WHERE r.status = 'scheduled' AND r.due_at <= ?
        ORDER BY r.due_at LIMIT ?`,
    )
    .bind(now, limit)
    .all<DueRow>();

  const endpoints = new Map<string, string>(); // device id -> endpoint, to wake each once
  for (const row of results) {
    const next = nextOccurrence(row.due_at, row.repeat, row.timezone, now, row.anchor_day ?? undefined);
    await db.batch([
      db
        .prepare(
          "INSERT OR IGNORE INTO notifications (id, device_id, reminder_id, title, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(`${row.id}@${row.due_at}`, row.device_id, row.id, row.title, now),
      next === null
        ? db
            .prepare("UPDATE reminders SET status = 'fired', updated_at = ? WHERE id = ? AND due_at = ?")
            .bind(now, row.id, row.due_at)
        : db
            .prepare("UPDATE reminders SET due_at = ?, updated_at = ? WHERE id = ? AND due_at = ?")
            .bind(next, now, row.id, row.due_at),
    ]);
    if (row.push_endpoint) endpoints.set(row.device_id, row.push_endpoint);
  }

  const summary: FireSummary = { fired: results.length, pushed: 0, gone: 0, failed: 0 };
  for (const [deviceId, endpoint] of endpoints) {
    const result = await send(endpoint);
    if (result === "sent") summary.pushed++;
    else if (result === "failed") summary.failed++;
    else {
      summary.gone++;
      await db.prepare("UPDATE devices SET push_endpoint = NULL WHERE id = ?").bind(deviceId).run();
    }
  }
  return summary;
}

export interface InboxItem {
  id: string;
  title: string;
  createdAt: number;
}

/** Hand over this device's waiting notifications, once. `UPDATE ... RETURNING` does
 * the "mark as delivered" and the "read them" in one atomic step, so two phones
 * waking at once can't both show the same reminder. */
export async function claimInbox(db: Db, deviceId: string, now: number): Promise<InboxItem[]> {
  const { results } = await db
    .prepare(
      `UPDATE notifications SET delivered_at = ?
        WHERE device_id = ? AND delivered_at IS NULL
        RETURNING id, title, created_at`,
    )
    .bind(now, deviceId)
    .all<{ id: string; title: string; created_at: number }>();
  return results
    .map((r) => ({ id: r.id, title: r.title, createdAt: r.created_at }))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** Housekeeping: delivered notifications are no use after a week. */
export async function purgeOldNotifications(db: Db, now: number): Promise<void> {
  await db
    .prepare("DELETE FROM notifications WHERE delivered_at IS NOT NULL AND delivered_at < ?")
    .bind(now - 7 * 24 * 3600_000)
    .run();
}

export async function queueNotification(
  db: Db,
  deviceId: string,
  title: string,
  now: number,
): Promise<void> {
  await db
    .prepare("INSERT INTO notifications (id, device_id, reminder_id, title, created_at) VALUES (?, ?, NULL, ?, ?)")
    .bind(crypto.randomUUID(), deviceId, title, now)
    .run();
}
