import { enqueueDelete, enqueueUpsert } from "@/core/outbox";
import { db as defaultDb, newId, type EntityRef, type PersonalOSDB, type Reminder } from "@/core/db";
import { isValidTimeZone, instantToWall, nextOccurrence, type Repeat } from "@/core/zoned";

export const TITLE_MAX = 120;
const REPEATS: readonly Repeat[] = ["none", "daily", "weekly", "monthly"];

export interface ReminderInput {
  title: string;
  dueAt: number;
  repeat: Repeat;
  timezone: string;
  link?: EntityRef | null;
}

/** Check a reminder BEFORE saving, with messages a person can act on. `now` lets a
 * NEW reminder be refused if it is in the past (editing an old one is allowed). */
export function validateReminder(input: ReminderInput, opts: { now: number; isNew: boolean }): ReminderInput {
  const title = input.title.trim().replace(/\s+/g, " ");
  if (!title) throw new Error("Give the reminder a title.");
  if (title.length > TITLE_MAX) throw new Error(`Keep the title under ${TITLE_MAX} characters.`);
  if (!Number.isSafeInteger(input.dueAt) || input.dueAt <= 0) throw new Error("Choose when to be reminded.");
  if (opts.isNew && input.dueAt <= opts.now) throw new Error("Choose a time in the future.");
  if (!REPEATS.includes(input.repeat)) throw new Error("Choose how often to repeat.");
  if (!isValidTimeZone(input.timezone)) throw new Error("That time zone isn't recognised.");
  return { ...input, title };
}

/** Day of the month a monthly reminder is anchored to (kept so "the 31st" stays put). */
function anchorFor(repeat: Repeat, dueAt: number, timezone: string): number | null {
  return repeat === "monthly" ? instantToWall(dueAt, timezone).day : null;
}

/** What the server needs to know, and no more. */
export function serverPayload(r: Reminder) {
  return { title: r.title, dueAt: r.dueAt, repeat: r.repeat, anchorDay: r.anchorDay, timezone: r.timezone };
}

/** Should the server know about this reminder? Only if it can still fire: a one-off
 * whose time has passed would fire the instant it arrived, and a done one is finished. */
export function shouldSync(r: Reminder, now: number): boolean {
  return !r.done && (r.repeat !== "none" || r.dueAt > now);
}

async function syncOne(r: Reminder, now: number, d: PersonalOSDB): Promise<void> {
  if (shouldSync(r, now)) await enqueueUpsert(r.id, serverPayload(r), d);
  else await enqueueDelete(r.id, d);
}

export async function addReminder(
  input: ReminderInput,
  now = Date.now(),
  d: PersonalOSDB = defaultDb,
): Promise<Reminder> {
  const clean = validateReminder(input, { now, isNew: true });
  const reminder: Reminder = {
    id: newId(),
    title: clean.title,
    dueAt: clean.dueAt,
    repeat: clean.repeat,
    anchorDay: anchorFor(clean.repeat, clean.dueAt, clean.timezone),
    timezone: clean.timezone,
    done: false,
    link: clean.link ?? null,
    createdAt: now,
  };
  await d.reminders.add(reminder);
  await syncOne(reminder, now, d);
  return reminder;
}

export async function updateReminder(
  id: string,
  input: ReminderInput,
  now = Date.now(),
  d: PersonalOSDB = defaultDb,
): Promise<Reminder> {
  const existing = await d.reminders.get(id);
  if (!existing) throw new Error("That reminder no longer exists.");
  const clean = validateReminder(input, { now, isNew: false });
  const updated: Reminder = {
    ...existing,
    title: clean.title,
    dueAt: clean.dueAt,
    repeat: clean.repeat,
    timezone: clean.timezone,
    anchorDay: anchorFor(clean.repeat, clean.dueAt, clean.timezone),
    // One rule: a reminder that can still fire is not done. So repeating ones never
    // are, and moving a finished one-off into the future brings it back to life.
    done: clean.repeat !== "none" || clean.dueAt > now ? false : existing.done,
  };
  await d.reminders.put(updated);
  await syncOne(updated, now, d);
  return updated;
}

/** Returns what was deleted so the caller can offer Undo. */
export async function deleteReminder(id: string, d: PersonalOSDB = defaultDb): Promise<Reminder | undefined> {
  const existing = await d.reminders.get(id);
  if (!existing) return undefined;
  await d.reminders.delete(id);
  await enqueueDelete(id, d);
  return existing;
}

export async function restoreReminder(r: Reminder, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<void> {
  await d.reminders.put(r);
  await syncOne(r, now, d);
}

/** Finish a one-off reminder (and cancel its notification if it hasn't fired yet).
 * A repeating one can't be "finished": skip to the next time instead. */
export async function markDone(id: string, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<void> {
  const r = await d.reminders.get(id);
  if (!r) return;
  if (r.repeat !== "none") return skipNext(id, now, d);
  const done = { ...r, done: true };
  await d.reminders.put(done);
  await syncOne(done, now, d);
}

export async function undoDone(id: string, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<void> {
  const r = await d.reminders.get(id);
  if (!r) return;
  const reopened = { ...r, done: false };
  await d.reminders.put(reopened);
  await syncOne(reopened, now, d);
}

/** Remind me again in a while. One-off reminders only: shifting a repeating one
 * would also shift every future repeat. */
export async function snooze(
  id: string,
  minutes: number,
  now = Date.now(),
  d: PersonalOSDB = defaultDb,
): Promise<void> {
  const r = await d.reminders.get(id);
  if (!r || r.repeat !== "none") return;
  const moved = { ...r, done: false, dueAt: Math.ceil((now + minutes * 60_000) / 60_000) * 60_000 };
  await d.reminders.put(moved);
  await syncOne(moved, now, d);
}

/** For a repeating reminder: skip straight to its next time. */
export async function skipNext(id: string, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<void> {
  const r = await d.reminders.get(id);
  if (!r || r.repeat === "none") return;
  const next = nextOccurrence(r.dueAt, r.repeat, r.timezone, Math.max(now, r.dueAt), r.anchorDay ?? undefined);
  if (next === null) return;
  const moved = { ...r, dueAt: next };
  await d.reminders.put(moved);
  await syncOne(moved, now, d);
}

/** The server fires repeating reminders by itself and moves them on. Do the same
 * here when the app opens, so the list shows the NEXT time, not a stale one. It
 * uses the same function and the same time zone, so both sides agree without
 * having to send anything. */
export async function rollForward(now = Date.now(), d: PersonalOSDB = defaultDb): Promise<number> {
  const stale = (await d.reminders.toArray()).filter((r) => r.repeat !== "none" && !r.done && r.dueAt <= now);
  for (const r of stale) {
    const next = nextOccurrence(r.dueAt, r.repeat, r.timezone, now, r.anchorDay ?? undefined);
    if (next !== null) await d.reminders.update(r.id, { dueAt: next });
  }
  return stale.length;
}

export async function listReminders(d: PersonalOSDB = defaultDb): Promise<Reminder[]> {
  return d.reminders.orderBy("dueAt").toArray();
}

/** After pairing a device, send everything that can still fire. */
export async function queueAllForSync(now = Date.now(), d: PersonalOSDB = defaultDb): Promise<number> {
  const all = (await d.reminders.toArray()).filter((r) => shouldSync(r, now));
  for (const r of all) await enqueueUpsert(r.id, serverPayload(r), d);
  return all.length;
}
