import { todayISO } from "@/core/dates";
import { db as defaultDb, type FocusActive, type FocusSession, type PersonalOSDB } from "@/core/db";
import { addReminder, deleteReminder } from "../reminders/repo";
import { deviceTimeZone } from "../reminders/times";

export const MINUTES_MAX = 240;
export const LABEL_MAX = 60;

export interface FocusInput {
  minutes: number;
  label: string;
  taskId: string | null;
}

export function validateFocus(input: FocusInput): FocusInput {
  if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > MINUTES_MAX) {
    throw new Error(`Choose between 1 and ${MINUTES_MAX} minutes.`);
  }
  const label = input.label.trim().replace(/\s+/g, " ");
  if (label.length > LABEL_MAX) throw new Error(`Keep the label under ${LABEL_MAX} characters.`);
  return { minutes: input.minutes, label, taskId: input.taskId };
}

export const getActive = (d: PersonalOSDB = defaultDb) => d.focusActive.get("active");

/** Start a session. A reminder is set for the moment it ends, so the phone buzzes
 * even if the app is closed or the screen is locked. */
export async function startFocus(input: FocusInput, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<FocusActive> {
  const clean = validateFocus(input);
  if (await getActive(d)) throw new Error("A focus session is already running.");
  const endsAt = now + clean.minutes * 60_000;
  const reminder = await addReminder(
    { title: clean.label ? `Focus finished: ${clean.label}` : "Focus session finished", dueAt: endsAt, repeat: "none", timezone: deviceTimeZone() },
    now,
    d,
  );
  const active: FocusActive = { id: "active", startedAt: now, endsAt, ...clean, reminderId: reminder.id };
  await d.focusActive.put(active);
  return active;
}

async function record(active: FocusActive, minutes: number, endedAt: number, d: PersonalOSDB): Promise<FocusSession> {
  const session: FocusSession = {
    id: String(active.startedAt), // one session per start time: recording twice changes nothing
    date: todayISO(new Date(endedAt)),
    minutes,
    label: active.label,
    taskId: active.taskId,
    endedAt,
  };
  await d.focusSessions.put(session);
  await d.focusActive.delete("active");
  if (active.reminderId) await deleteReminder(active.reminderId, d);
  return session;
}

/** If the running session's time is up, record it. Safe to call as often as you like. */
export async function finishIfDue(now = Date.now(), d: PersonalOSDB = defaultDb): Promise<FocusSession | null> {
  const active = await getActive(d);
  if (!active || now < active.endsAt) return null;
  return record(active, active.minutes, active.endsAt, d);
}

/** Stop before the end. Whole minutes done so far are kept; under a minute counts as nothing. */
export async function stopEarly(now = Date.now(), d: PersonalOSDB = defaultDb): Promise<number> {
  const active = await getActive(d);
  if (!active) return 0;
  const done = Math.min(active.minutes, Math.floor((now - active.startedAt) / 60_000));
  if (done >= 1) {
    await record(active, done, now, d);
    return done;
  }
  await d.focusActive.delete("active");
  if (active.reminderId) await deleteReminder(active.reminderId, d);
  return 0;
}

export async function listSessions(d: PersonalOSDB = defaultDb): Promise<FocusSession[]> {
  return (await d.focusSessions.toArray()).sort((a, b) => b.endedAt - a.endedAt);
}

export async function deleteSession(id: string, d: PersonalOSDB = defaultDb): Promise<FocusSession | undefined> {
  const existing = await d.focusSessions.get(id);
  if (existing) await d.focusSessions.delete(id);
  return existing;
}

export async function restoreSession(s: FocusSession, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.focusSessions.put(s);
}

