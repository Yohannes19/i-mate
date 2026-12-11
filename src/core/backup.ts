import {
  type Expense,
  type JournalEntry,
  type PersonalOSDB,
  type PlanDay,
  type Reminder,
  type Setting,
  type DoseLog,
  type Medication,
  type Subscription,
  type Workout,
  type WorkoutSet,
} from "./db";
import { isObject, RECORD_CHECKS } from "./records";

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
  /** Added with the Journal; older files simply have none. */
  journal: JournalEntry[];
  /** Added with the workout plan; older files simply have none. */
  planDays: PlanDay[];
  /** Added with Subscriptions and Medication; older files simply have none. */
  subscriptions: Subscription[];
  medications: Medication[];
  doseLogs: DoseLog[];
}

export async function exportBackup(db: PersonalOSDB, now: Date = new Date()): Promise<Backup> {
  const [expenses, workouts, sets, allSettings, reminders, journal, planDays, subscriptions, medications, doseLogs] = await Promise.all([
    db.expenses.toArray(),
    db.workouts.toArray(),
    db.sets.toArray(),
    db.settings.toArray(),
    db.reminders.toArray(),
    db.journal.toArray(),
    db.planDays.toArray(),
    db.subscriptions.toArray(),
    db.medications.toArray(),
    db.doseLogs.toArray(),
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
    journal,
    planDays,
    subscriptions,
    medications,
    doseLogs,
  };
}

/** Settings that belong to one device and must not travel in a backup. */
export const DEVICE_ONLY_SETTINGS = ["apiToken", "deviceId", "accountEmail", "syncEnabled", "syncAccount", "syncCursor", "preSyncBackup"];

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
    if (!isObject(e) || !RECORD_CHECKS.expenses(e)) {
      fail("expense", i);
    }
    return e as unknown as Expense;
  });

  const workouts = list("workouts").map((w, i) => {
    if (!isObject(w) || !RECORD_CHECKS.workouts(w)) {
      fail("workout", i);
    }
    return w as unknown as Workout;
  });

  const workoutIds = new Set(workouts.map((w) => w.id));
  const sets = list("sets").map((s, i) => {
    if (!isObject(s) || !RECORD_CHECKS.sets(s) || !workoutIds.has(s.workoutId as string) /* a set must belong to a workout in this file */) {
      fail("set", i);
    }
    return s as unknown as WorkoutSet;
  });

  // Optional: files saved before budgets existed have no "settings".
  const settings = (Array.isArray(raw.settings) ? raw.settings : []).map((s, i) => {
    if (!isObject(s) || !RECORD_CHECKS.settings(s)) {
      fail("setting", i);
    }
    return s as unknown as Setting;
  });

  const reminders = (Array.isArray(raw.reminders) ? raw.reminders : []).map((r, i) => {
    if (!isObject(r) || !RECORD_CHECKS.reminders(r)) {
      fail("reminder", i);
    }
    return r as unknown as Reminder;
  });

  const optional = (key: string): unknown[] => (Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []);

  const journal = optional("journal").map((j, i) => {
    if (!isObject(j) || !RECORD_CHECKS.journal(j)) {
      fail("journal entry", i);
    }
    return j as unknown as JournalEntry;
  });
  const planDays = optional("planDays").map((p, i) => {
    if (!isObject(p) || !RECORD_CHECKS.planDays(p)) {
      fail("plan day", i);
    }
    return p as unknown as PlanDay;
  });

  const subscriptions = optional("subscriptions").map((s, i) => {
    if (!isObject(s) || !RECORD_CHECKS.subscriptions(s)) {
      fail("subscription", i);
    }
    return s as unknown as Subscription;
  });

  const medications = optional("medications").map((m, i) => {
    if (!isObject(m) || !RECORD_CHECKS.medications(m)) {
      fail("medication", i);
    }
    return m as unknown as Medication;
  });
  const medicationIds = new Set(medications.map((m) => m.id));
  const doseLogs = optional("doseLogs").map((l, i) => {
    if (!isObject(l) || !RECORD_CHECKS.doseLogs(l) || !medicationIds.has(l.medicationId as string) /* a log must belong to a medication in this file */) {
      fail("dose log", i);
    }
    return l as unknown as DoseLog;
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
    journal,
    planDays,
    subscriptions,
    medications,
    doseLogs,
  };
}

/** Replace everything with the backup, all or nothing. */
export async function restoreBackup(db: PersonalOSDB, backup: Backup): Promise<void> {
  await db.transaction(
    "rw",
    [db.expenses, db.workouts, db.sets, db.settings, db.reminders, db.journal, db.planDays, db.subscriptions, db.medications, db.doseLogs],
    async () => {
    // Settings are replaced EXCEPT this device's own pairing, which a restore must not erase.
    const keep = (await db.settings.toArray()).filter((s) => DEVICE_ONLY_SETTINGS.includes(s.key));
    await Promise.all([
      db.expenses.clear(),
      db.workouts.clear(),
      db.sets.clear(),
      db.settings.clear(),
      db.reminders.clear(),
      db.journal.clear(),
      db.planDays.clear(),
      db.subscriptions.clear(),
      db.medications.clear(),
      db.doseLogs.clear(),
    ]);
    await db.settings.bulkAdd(keep);
    await db.reminders.bulkAdd(backup.reminders);
    await db.expenses.bulkAdd(backup.expenses);
    await db.workouts.bulkAdd(backup.workouts);
    await db.sets.bulkAdd(backup.sets);
    await db.settings.bulkAdd(backup.settings);
    await db.journal.bulkAdd(backup.journal);
    await db.planDays.bulkAdd(backup.planDays);
    await db.subscriptions.bulkAdd(backup.subscriptions);
    await db.medications.bulkAdd(backup.medications);
    await db.doseLogs.bulkAdd(backup.doseLogs);
    },
  );
}

export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `personalos-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
