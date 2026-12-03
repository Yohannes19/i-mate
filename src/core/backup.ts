import {
  CATEGORIES,
  type Expense,
  type PersonalOSDB,
  type Setting,
  type Workout,
  type WorkoutSet,
} from "./db";
import { isISODate } from "./dates";

/** Backup and restore. Data lives only on this device, so a file you keep
 * somewhere safe is the ONLY recovery from a lost phone or cleared browser. */

export const BACKUP_VERSION = 1;

export interface Backup {
  app: "personalos";
  version: number;
  exportedAt: string;
  expenses: Expense[];
  workouts: Workout[];
  sets: WorkoutSet[];
  /** Added after the first release; older files simply have none. */
  settings: Setting[];
}

export async function exportBackup(db: PersonalOSDB, now: Date = new Date()): Promise<Backup> {
  const [expenses, workouts, sets, settings] = await Promise.all([
    db.expenses.toArray(),
    db.workouts.toArray(),
    db.sets.toArray(),
    db.settings.toArray(),
  ]);
  return {
    app: "personalos",
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    expenses,
    workouts,
    sets,
    settings,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isWholeNumber = (v: unknown, min = 0): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min;

function fail(what: string, index: number): never {
  throw new Error(`This file isn't a valid backup: ${what} #${index + 1} is malformed.`);
}

/** Read and STRICTLY validate a backup file. Throws a readable Error instead of
 * letting half-valid data replace real data. */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a personalOS backup (it isn't valid JSON).");
  }
  if (!isObject(raw) || raw.app !== "personalos") {
    throw new Error("This file isn't a personalOS backup.");
  }
  if (raw.version !== BACKUP_VERSION) {
    throw new Error(
      `This backup is from a different version of personalOS (${String(raw.version)}).`,
    );
  }
  const list = (key: string): unknown[] => {
    const value = raw[key];
    if (!Array.isArray(value)) throw new Error(`This file isn't a valid backup: "${key}" is missing.`);
    return value;
  };

  const expenses = list("expenses").map((e, i) => {
    if (
      !isObject(e) ||
      !isString(e.id) ||
      !isWholeNumber(e.amountCents, 1) ||
      !(CATEGORIES as readonly unknown[]).includes(e.category) ||
      typeof e.note !== "string" ||
      !isString(e.date) ||
      !isISODate(e.date) ||
      !isWholeNumber(e.createdAt)
    ) {
      fail("expense", i);
    }
    return e as unknown as Expense;
  });

  const workouts = list("workouts").map((w, i) => {
    if (
      !isObject(w) ||
      !isString(w.id) ||
      !isString(w.date) ||
      !isISODate(w.date) ||
      typeof w.name !== "string" ||
      !isWholeNumber(w.createdAt)
    ) {
      fail("workout", i);
    }
    return w as unknown as Workout;
  });

  const workoutIds = new Set(workouts.map((w) => w.id));
  const sets = list("sets").map((s, i) => {
    if (
      !isObject(s) ||
      !isString(s.id) ||
      !isString(s.workoutId) ||
      !workoutIds.has(s.workoutId) || // a set must belong to a workout in this file
      !isString(s.exercise) ||
      !isWholeNumber(s.reps, 1) ||
      !isWholeNumber(s.weightGrams) ||
      !isWholeNumber(s.createdAt)
    ) {
      fail("set", i);
    }
    return s as unknown as WorkoutSet;
  });

  // Optional: files saved before budgets existed have no "settings".
  const settings = (Array.isArray(raw.settings) ? raw.settings : []).map((s, i) => {
    if (
      !isObject(s) ||
      !isString(s.key) ||
      !(s.value === null || typeof s.value === "string" || (typeof s.value === "number" && Number.isFinite(s.value)))
    ) {
      fail("setting", i);
    }
    return s as unknown as Setting;
  });

  return {
    app: "personalos",
    version: BACKUP_VERSION,
    exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "",
    expenses,
    workouts,
    sets,
    settings,
  };
}

/** Replace everything with the backup, all or nothing. */
export async function restoreBackup(db: PersonalOSDB, backup: Backup): Promise<void> {
  await db.transaction("rw", db.expenses, db.workouts, db.sets, db.settings, async () => {
    await Promise.all([db.expenses.clear(), db.workouts.clear(), db.sets.clear(), db.settings.clear()]);
    await db.expenses.bulkAdd(backup.expenses);
    await db.workouts.bulkAdd(backup.workouts);
    await db.sets.bulkAdd(backup.sets);
    await db.settings.bulkAdd(backup.settings);
  });
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `personalos-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
