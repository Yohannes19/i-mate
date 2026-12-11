import Dexie, { type EntityTable } from "dexie";
import type { ISODate } from "./dates";
import type { Repeat } from "./zoned";

/** Everything personalOS knows lives here, in the browser's IndexedDB on THIS
 * device. Nothing is sent anywhere. Each module owns its own tables; adding a
 * module means adding tables in a new schema version (never editing an old one). */

export const CATEGORIES = [
  "food",
  "transport",
  "home",
  "fun",
  "health",
  "shopping",
  "bills",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Expense {
  id: string;
  amountCents: number; // whole cents, always positive
  category: Category;
  note: string;
  date: ISODate; // the day it was spent, local calendar
  createdAt: number; // ms since epoch
}

export interface Workout {
  id: string;
  date: ISODate;
  name: string;
  createdAt: number;
  /** The plan day this workout was started from, if any (older workouts have none). */
  planDayId?: string | null;
}

/** One exercise in the plan: what to do and how many sets of how many reps. */
export interface PlanExercise {
  name: string;
  sets: number;
  reps: number;
}

/** One training day of the weekly plan, e.g. "Upper A" with its list of exercises. */
export interface PlanDay {
  id: string;
  name: string;
  /** Position in the week's order, starting at 0. */
  order: number;
  exercises: PlanExercise[];
}

export interface WorkoutSet {
  id: string;
  workoutId: string;
  exercise: string;
  reps: number;
  weightGrams: number; // whole grams; 0 for bodyweight
  createdAt: number;
}

/** A pointer to something in another module ("this workout", "that expense"), so
 * modules can refer to each other's things without knowing how they are stored. */
export interface EntityRef {
  module: string;
  id: string;
}

export interface Reminder {
  id: string;
  title: string;
  /** When it next fires, as an instant (ms since epoch). For repeating reminders
   * this moves forward each time it fires. */
  dueAt: number;
  repeat: Repeat;
  /** Day of the month for monthly repeats, so "the 31st" stays on the 31st. */
  anchorDay: number | null;
  /** IANA time zone the wall-clock time belongs to, e.g. "Europe/Berlin". */
  timezone: string;
  /** A one-off reminder you have dealt with. Repeating ones are never "done". */
  done: boolean;
  link: EntityRef | null;
  createdAt: number;
}

export type Mood = 1 | 2 | 3 | 4 | 5;

/** One journal entry per day; the date is the key. */
export interface JournalEntry {
  date: ISODate;
  mood: Mood;
  text: string;
  updatedAt: number;
}

/** Something taken regularly: a pill, a vitamin. */
export interface Medication {
  id: string;
  name: string;
  /** Free-form, short: "10 mg", "2 tablets". May be empty. */
  dose: string;
  /** How many times a day it is taken, 1 to 4. */
  perDay: number;
  /** Paused ones stay in the list but are no longer expected. */
  active: boolean;
  createdAt: number;
}

/** How many doses of one medication were taken on one day. The id is `${medicationId}|${date}`. */
export interface DoseLog {
  id: string;
  medicationId: string;
  date: ISODate;
  taken: number;
}

/** What sync remembers about each record it has seen: a fingerprint of its content, so a change is
 * noticed by comparing, and whether that change still has to be sent. Never part of a backup. */
export interface SyncMeta {
  /** `${table}|${id}` */
  k: string;
  table: string;
  id: string;
  /** Fingerprint of the record as last seen ("" for a deleted one). */
  hash: string;
  /** When it last changed (ms): the later of two conflicting edits wins. */
  updatedAt: number;
  dirty: boolean;
  deleted: boolean;
}

export type BillingPeriod = "weekly" | "monthly" | "yearly";

/** Something that charges you again and again (streaming, gym, insurance...). */
export interface Subscription {
  id: string;
  name: string;
  amountCents: number; // per billing period, whole cents, always positive
  period: BillingPeriod;
  /** A date it charged or will charge; later renewals are worked out from it. */
  anchorDate: ISODate;
  /** Paused or cancelled ones stay in the list but stop counting. */
  active: boolean;
  createdAt: number;
}

/** A change waiting to reach the server. Kept on the device so it survives being
 * offline or closing the app, and is retried until the server accepts it. */
export interface OutboxItem {
  id?: number; // assigned by the database, in order
  kind: "reminder.upsert" | "reminder.delete";
  entityId: string;
  payload: string; // JSON, or "" for a delete
  attempts: number;
  createdAt: number;
}

/** Small key/value preferences, e.g. the monthly budget. */
export interface Setting {
  key: string;
  value: number | string | null;
}

export type PersonalOSDB = Dexie & {
  expenses: EntityTable<Expense, "id">;
  workouts: EntityTable<Workout, "id">;
  sets: EntityTable<WorkoutSet, "id">;
  settings: EntityTable<Setting, "key">;
  reminders: EntityTable<Reminder, "id">;
  journal: EntityTable<JournalEntry, "date">;
  planDays: EntityTable<PlanDay, "id">;
  medications: EntityTable<Medication, "id">;
  syncMeta: EntityTable<SyncMeta, "k">;
  doseLogs: EntityTable<DoseLog, "id">;
  subscriptions: EntityTable<Subscription, "id">;
  outbox: EntityTable<OutboxItem, "id">;
};

export function createDatabase(name = "personalos"): PersonalOSDB {
  const db = new Dexie(name) as PersonalOSDB;
  // Only fields you search or sort by are listed (indexes); the rest are stored anyway.
  db.version(1).stores({
    expenses: "id, date, category",
    workouts: "id, date",
    sets: "id, workoutId, exercise",
  });
  // Version 2 adds preferences. Old versions are never edited: Dexie upgrades a
  // device's existing data step by step, so changing v1 would corrupt it.
  db.version(2).stores({ settings: "key" });
  // Version 3: reminders, and the queue of changes to send to the server.
  db.version(3).stores({ reminders: "id, dueAt", outbox: "++id, entityId" });
  // Version 4: habits, journal and tasks. (Booleans can't be indexed, so `done` isn't.)
  db.version(4).stores({
    habits: "id",
    habitChecks: "id, habitId, date",
    journal: "date",
    tasks: "id, dueDate",
  });
  // Version 5: notes, focus sessions (and the one running now), body weight.
  db.version(5).stores({
    notes: "id, updatedAt",
    focusSessions: "id, date",
    focusActive: "id",
    weights: "date",
  });
  // Version 6: Habits, Tasks, Notes, Focus and Body were removed from the app, so their
  // tables are dropped (`null` deletes a table). The earlier versions above stay exactly
  // as they were: Dexie upgrades a device step by step, so history is never edited.
  db.version(6).stores({
    habits: null,
    habitChecks: null,
    tasks: null,
    notes: null,
    focusSessions: null,
    focusActive: null,
    weights: null,
  });
  // Version 7: the weekly workout plan.
  db.version(7).stores({ planDays: "id, order" });
  // Version 8: subscriptions and medication.
  db.version(8).stores({ subscriptions: "id", medications: "id", doseLogs: "id, date" });
  // Version 9: what sync has seen of each record.
  db.version(9).stores({ syncMeta: "k" });
  return db;
}

export const db = createDatabase();

export function newId(): string {
  return crypto.randomUUID();
}
