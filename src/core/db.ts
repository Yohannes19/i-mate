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

export interface Habit {
  id: string;
  name: string;
  createdAt: number;
}

/** One day a habit was done. The id is `${habitId}:${date}`, so marking the same day
 * twice can only ever produce one row. */
export interface HabitCheck {
  id: string;
  habitId: string;
  date: ISODate;
}

export type Mood = 1 | 2 | 3 | 4 | 5;

/** One journal entry per day; the date is the key. */
export interface JournalEntry {
  date: ISODate;
  mood: Mood;
  text: string;
  updatedAt: number;
}

export type TaskPriority = "normal" | "high";

export interface Task {
  id: string;
  title: string;
  dueDate: ISODate | null;
  priority: TaskPriority;
  done: boolean;
  doneAt: number | null;
  createdAt: number;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

/** A finished focus session. The id is the start time, so recording one twice is harmless. */
export interface FocusSession {
  id: string;
  date: ISODate; // the local day it ended
  minutes: number;
  label: string;
  taskId: string | null;
  endedAt: number;
}

/** The focus session running right now (at most one: the row id is always "active").
 * Kept in the database so closing the app or reloading doesn't lose the timer. */
export interface FocusActive {
  id: "active";
  startedAt: number;
  endsAt: number;
  minutes: number;
  label: string;
  taskId: string | null;
  /** The reminder that will buzz the phone when the session ends. */
  reminderId: string | null;
}

/** One weight per day; the date is the key. */
export interface WeightEntry {
  date: ISODate;
  grams: number;
  updatedAt: number;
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
  habits: EntityTable<Habit, "id">;
  habitChecks: EntityTable<HabitCheck, "id">;
  journal: EntityTable<JournalEntry, "date">;
  tasks: EntityTable<Task, "id">;
  notes: EntityTable<Note, "id">;
  focusSessions: EntityTable<FocusSession, "id">;
  focusActive: EntityTable<FocusActive, "id">;
  weights: EntityTable<WeightEntry, "date">;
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
  return db;
}

export const db = createDatabase();

export function newId(): string {
  return crypto.randomUUID();
}
