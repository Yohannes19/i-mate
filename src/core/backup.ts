import {
  CATEGORIES,
  type Expense,
  type Habit,
  type HabitCheck,
  type FocusSession,
  type JournalEntry,
  type Note,
  type PersonalOSDB,
  type Reminder,
  type Setting,
  type Task,
  type WeightEntry,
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
  /** Added with the Reminders module; older files simply have none. */
  reminders: Reminder[];
  /** Added with Habits, Journal and Tasks; older files simply have none. */
  habits: Habit[];
  habitChecks: HabitCheck[];
  journal: JournalEntry[];
  tasks: Task[];
  /** Added with Notes, Focus and Body. */
  notes: Note[];
  focusSessions: FocusSession[];
  weights: WeightEntry[];
}

export async function exportBackup(db: PersonalOSDB, now: Date = new Date()): Promise<Backup> {
  const [expenses, workouts, sets, allSettings, reminders, habits, habitChecks, journal, tasks, notes, focusSessions, weights] = await Promise.all([
    db.expenses.toArray(),
    db.workouts.toArray(),
    db.sets.toArray(),
    db.settings.toArray(),
    db.reminders.toArray(),
    db.habits.toArray(),
    db.habitChecks.toArray(),
    db.journal.toArray(),
    db.tasks.toArray(),
    db.notes.toArray(),
    db.focusSessions.toArray(),
    db.weights.toArray(),
  ]);
  // The pairing token is a credential for THIS device, not your data: a backup file
  // that can be shared or lost must never contain it.
  const settings = allSettings.filter((s) => !DEVICE_ONLY_SETTINGS.includes(s.key));
  return {
    app: "personalos",
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    expenses,
    workouts,
    sets,
    settings,
    reminders,
    habits,
    habitChecks,
    journal,
    tasks,
    notes,
    focusSessions,
    weights,
  };
}

/** Settings that belong to one device and must not travel in a backup. */
export const DEVICE_ONLY_SETTINGS = ["apiToken", "deviceId"];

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

  const reminders = (Array.isArray(raw.reminders) ? raw.reminders : []).map((r, i) => {
    if (
      !isObject(r) ||
      !isString(r.id) ||
      !isString(r.title) ||
      !isWholeNumber(r.dueAt) ||
      !["none", "daily", "weekly", "monthly"].includes(r.repeat as string) ||
      !(r.anchorDay === null || isWholeNumber(r.anchorDay, 1)) ||
      !isString(r.timezone) ||
      typeof r.done !== "boolean" ||
      !isWholeNumber(r.createdAt)
    ) {
      fail("reminder", i);
    }
    return r as unknown as Reminder;
  });

  const optional = (key: string): unknown[] => (Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []);

  const habits = optional("habits").map((h, i) => {
    if (!isObject(h) || !isString(h.id) || !isString(h.name) || !isWholeNumber(h.createdAt)) fail("habit", i);
    return h as unknown as Habit;
  });
  const habitIds = new Set(habits.map((h) => h.id));
  const habitChecks = optional("habitChecks").map((c, i) => {
    if (
      !isObject(c) ||
      !isString(c.id) ||
      !isString(c.habitId) ||
      !habitIds.has(c.habitId) || // a check must belong to a habit in this file
      !isString(c.date) ||
      !isISODate(c.date) ||
      c.id !== `${c.habitId}:${c.date}`
    ) {
      fail("habit check", i);
    }
    return c as unknown as HabitCheck;
  });
  const journal = optional("journal").map((j, i) => {
    if (
      !isObject(j) ||
      !isString(j.date) ||
      !isISODate(j.date) ||
      !isWholeNumber(j.mood, 1) ||
      (j.mood as number) > 5 ||
      typeof j.text !== "string" ||
      !isWholeNumber(j.updatedAt)
    ) {
      fail("journal entry", i);
    }
    return j as unknown as JournalEntry;
  });
  const tasks = optional("tasks").map((t, i) => {
    if (
      !isObject(t) ||
      !isString(t.id) ||
      !isString(t.title) ||
      !(t.dueDate === null || (isString(t.dueDate) && isISODate(t.dueDate))) ||
      !["normal", "high"].includes(t.priority as string) ||
      typeof t.done !== "boolean" ||
      !(t.doneAt === null || isWholeNumber(t.doneAt)) ||
      !isWholeNumber(t.createdAt)
    ) {
      fail("task", i);
    }
    return t as unknown as Task;
  });

  const notes = optional("notes").map((n, i) => {
    if (
      !isObject(n) ||
      !isString(n.id) ||
      typeof n.title !== "string" ||
      typeof n.body !== "string" ||
      typeof n.pinned !== "boolean" ||
      !isWholeNumber(n.createdAt) ||
      !isWholeNumber(n.updatedAt)
    ) {
      fail("note", i);
    }
    return n as unknown as Note;
  });
  const focusSessions = optional("focusSessions").map((f, i) => {
    if (
      !isObject(f) ||
      !isString(f.id) ||
      !isString(f.date) ||
      !isISODate(f.date) ||
      !isWholeNumber(f.minutes, 1) ||
      typeof f.label !== "string" ||
      !(f.taskId === null || isString(f.taskId)) ||
      !isWholeNumber(f.endedAt)
    ) {
      fail("focus session", i);
    }
    return f as unknown as FocusSession;
  });
  const weights = optional("weights").map((w, i) => {
    if (
      !isObject(w) ||
      !isString(w.date) ||
      !isISODate(w.date) ||
      !isWholeNumber(w.grams, 1) ||
      !isWholeNumber(w.updatedAt)
    ) {
      fail("weight", i);
    }
    return w as unknown as WeightEntry;
  });

  return {
    app: "personalos",
    version: BACKUP_VERSION,
    exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : "",
    expenses,
    workouts,
    sets,
    settings,
    reminders,
    habits,
    habitChecks,
    journal,
    tasks,
    notes,
    focusSessions,
    weights,
  };
}

/** Replace everything with the backup, all or nothing. */
export async function restoreBackup(db: PersonalOSDB, backup: Backup): Promise<void> {
  await db.transaction(
    "rw",
    [db.expenses, db.workouts, db.sets, db.settings, db.reminders, db.habits, db.habitChecks, db.journal, db.tasks, db.notes, db.focusSessions, db.focusActive, db.weights],
    async () => {
    // Settings are replaced EXCEPT this device's own pairing, which a restore must not erase.
    const keep = (await db.settings.toArray()).filter((s) => DEVICE_ONLY_SETTINGS.includes(s.key));
    await Promise.all([
      db.expenses.clear(),
      db.workouts.clear(),
      db.sets.clear(),
      db.settings.clear(),
      db.reminders.clear(),
      db.habits.clear(),
      db.habitChecks.clear(),
      db.journal.clear(),
      db.tasks.clear(),
      db.notes.clear(),
      db.focusSessions.clear(),
      db.focusActive.clear(), // a running timer's reminder is gone after a restore, so the timer goes too
      db.weights.clear(),
    ]);
    await db.settings.bulkAdd(keep);
    await db.reminders.bulkAdd(backup.reminders);
    await db.expenses.bulkAdd(backup.expenses);
    await db.workouts.bulkAdd(backup.workouts);
    await db.sets.bulkAdd(backup.sets);
    await db.settings.bulkAdd(backup.settings);
    await db.habits.bulkAdd(backup.habits);
    await db.habitChecks.bulkAdd(backup.habitChecks);
    await db.journal.bulkAdd(backup.journal);
    await db.tasks.bulkAdd(backup.tasks);
    await db.notes.bulkAdd(backup.notes);
    await db.focusSessions.bulkAdd(backup.focusSessions);
    await db.weights.bulkAdd(backup.weights);
    },
  );
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `personalos-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
