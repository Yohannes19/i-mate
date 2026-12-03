import Dexie, { type EntityTable } from "dexie";
import type { ISODate } from "./dates";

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
  return db;
}

export const db = createDatabase();

export function newId(): string {
  return crypto.randomUUID();
}
