import { isISODate } from "./dates";
import { CATEGORIES, type PersonalOSDB } from "./db";

/** The rules a stored record must satisfy, written once. A backup file and a record arriving
 * from the server are both untrusted, and both are checked with these before they are used. */

/** The kinds of record that sync, and the names of their tables. */
export const SYNC_TABLES = ["expenses", "workouts", "sets", "settings", "reminders", "journal", "planDays", "subscriptions", "medications", "doseLogs"] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/** Which field is a record's key (its id). */
export const KEY_FIELD: Record<SyncTable, string> = {
  expenses: "id",
  workouts: "id",
  sets: "id",
  settings: "key",
  reminders: "id",
  journal: "date",
  planDays: "id",
  subscriptions: "id",
  medications: "id",
  doseLogs: "id",
};

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;
export const isWholeNumber = (v: unknown, min = 0): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;

type Check = (v: Record<string, unknown>) => boolean;

/** Each check looks at ONE record on its own. (That a set belongs to a workout in the same file is
 * a property of a whole file, so the backup parser checks it separately.) */
export const RECORD_CHECKS: Record<SyncTable, Check> = {
  expenses: (e) =>
    isString(e.id) &&
    isWholeNumber(e.amountCents, 1) &&
    (CATEGORIES as readonly unknown[]).includes(e.category) &&
    typeof e.note === "string" &&
    isString(e.date) &&
    isISODate(e.date) &&
    isWholeNumber(e.createdAt),
  workouts: (w) => isString(w.id) && isString(w.date) && isISODate(w.date) && typeof w.name === "string" && isWholeNumber(w.createdAt),
  sets: (s) =>
    isString(s.id) && isString(s.workoutId) && isString(s.exercise) && isWholeNumber(s.reps, 1) && isWholeNumber(s.weightGrams) && isWholeNumber(s.createdAt),
  settings: (s) => isString(s.key) && (s.value === null || typeof s.value === "string" || (typeof s.value === "number" && Number.isFinite(s.value))),
  reminders: (r) =>
    isString(r.id) &&
    isString(r.title) &&
    isWholeNumber(r.dueAt) &&
    ["none", "daily", "weekly", "monthly"].includes(r.repeat as string) &&
    (r.anchorDay === null || isWholeNumber(r.anchorDay, 1)) &&
    isString(r.timezone) &&
    typeof r.done === "boolean" &&
    isWholeNumber(r.createdAt),
  journal: (j) =>
    isString(j.date) && isISODate(j.date) && isWholeNumber(j.mood, 1) && (j.mood as number) <= 5 && typeof j.text === "string" && isWholeNumber(j.updatedAt),
  planDays: (p) =>
    isString(p.id) &&
    isString(p.name) &&
    isWholeNumber(p.order) &&
    Array.isArray(p.exercises) &&
    p.exercises.length <= 20 &&
    p.exercises.every(
      (e) => isObject(e) && isString(e.name) && isWholeNumber(e.sets, 1) && (e.sets as number) <= 10 && isWholeNumber(e.reps, 1) && (e.reps as number) <= 100,
    ),
  subscriptions: (s) =>
    isString(s.id) &&
    isString(s.name) &&
    isWholeNumber(s.amountCents, 1) &&
    ["weekly", "monthly", "yearly"].includes(s.period as string) &&
    isString(s.anchorDate) &&
    isISODate(s.anchorDate) &&
    typeof s.active === "boolean" &&
    isWholeNumber(s.createdAt),
  medications: (m) =>
    isString(m.id) && isString(m.name) && typeof m.dose === "string" && isWholeNumber(m.perDay, 1) && (m.perDay as number) <= 4 && typeof m.active === "boolean" && isWholeNumber(m.createdAt),
  doseLogs: (l) => isString(l.id) && isString(l.medicationId) && isString(l.date) && isISODate(l.date) && isWholeNumber(l.taken, 1) && (l.taken as number) <= 4,
};

/** True when `value` is a well-formed record of `table`, whose key is `id`. */
export function isValidRecord(table: SyncTable, id: string, value: unknown): boolean {
  return isObject(value) && RECORD_CHECKS[table](value) && value[KEY_FIELD[table]] === id;
}

/** The Dexie table for a kind of record. */
export const tableOf = (d: PersonalOSDB, table: SyncTable) => d.table(table);
