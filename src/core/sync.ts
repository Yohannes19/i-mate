import { api, ApiError, getEmail, getToken, type SyncChange } from "./api";
import { DEVICE_ONLY_SETTINGS, exportBackup, parseBackup, restoreBackup } from "./backup";
import { db as defaultDb, type PersonalOSDB, type SyncMeta } from "./db";
import { isValidRecord, KEY_FIELD, SYNC_TABLES, type SyncTable } from "./records";

/** Sync: your records follow your account, so a new phone, or a phone whose browser data was cleared,
 * gets them back.
 *
 * How a change is noticed. Modules know nothing about sync. Instead each record is FINGERPRINTED
 * (`syncMeta`), and a scan compares every record with the fingerprint it had last time:
 *   - a new or different fingerprint: the record changed (or is new), so it must be sent;
 *   - a fingerprint whose record is gone: it was deleted, so a "deleted" marker is sent.
 * This also covers Undo, restoring a backup file and anything a future module does, with no hooks.
 *
 * A run is: scan, then pull what is new on the server, then push what is dirty. Everything is idempotent,
 * so a run cut off half-way is simply repeated. If two phones changed the same record, the later change wins. */

const DEVICE_ONLY = new Set(DEVICE_ONLY_SETTINGS);
const PUSH_BATCH = 200;

const keyOf = (table: string, id: string) => `${table}|${id}`;

// --- Fingerprints --------------------------------------------------------------------

/** JSON with sorted keys, so two equal records always give the same text. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** A 53-bit fingerprint (cyrb53). Not secret, only for noticing that something changed. */
export function fingerprint(value: unknown): string {
  const text = stableStringify(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// --- Settings kept by sync itself (device-only: see DEVICE_ONLY_SETTINGS) ---------------

async function getSetting(d: PersonalOSDB, key: string) {
  return (await d.settings.get(key))?.value ?? null;
}

export const isEnabled = async (d: PersonalOSDB = defaultDb) => (await getSetting(d, "syncEnabled")) === 1;

// --- The three steps -----------------------------------------------------------------

const syncTables = (d: PersonalOSDB) => SYNC_TABLES.map((t) => d.table(t));

async function rowsOf(d: PersonalOSDB, table: SyncTable): Promise<Record<string, unknown>[]> {
  const rows = (await d.table(table).toArray()) as Record<string, unknown>[];
  return table === "settings" ? rows.filter((r) => !DEVICE_ONLY.has(String(r.key))) : rows;
}

/** Compare every record with its fingerprint and mark what changed. Returns how many. */
export async function scan(d: PersonalOSDB = defaultDb, now = Date.now()): Promise<number> {
  return d.transaction("rw", [...syncTables(d), d.syncMeta], async () => {
    const metas = new Map((await d.syncMeta.toArray()).map((m) => [m.k, m]));
    const seen = new Set<string>();
    const changed: SyncMeta[] = [];
    for (const table of SYNC_TABLES) {
      for (const row of await rowsOf(d, table)) {
        const id = String(row[KEY_FIELD[table]]);
        const k = keyOf(table, id);
        seen.add(k);
        const hash = fingerprint(row);
        const meta = metas.get(k);
        if (!meta || meta.deleted || meta.hash !== hash) changed.push({ k, table, id, hash, updatedAt: now, dirty: true, deleted: false });
      }
    }
    for (const meta of metas.values()) {
      if (!seen.has(meta.k) && !meta.deleted) changed.push({ ...meta, hash: "", updatedAt: now, dirty: true, deleted: true });
    }
    if (changed.length) await d.syncMeta.bulkPut(changed);
    return changed.length;
  });
}

type Send = (token: string, changes: SyncChange[]) => Promise<unknown>;
type Fetch = (token: string, since: number) => ReturnType<typeof api.syncPull>;

/** Send everything marked dirty, in batches. Returns how many records were sent. */
export async function push(d: PersonalOSDB, token: string, send: Send = api.syncPush): Promise<number> {
  let sent = 0;
  for (let round = 0; round < 100; round++) {
    const dirty = await d.syncMeta.filter((m) => m.dirty).limit(PUSH_BATCH).toArray();
    const changes: SyncChange[] = [];
    const sentMetas: SyncMeta[] = [];
    for (const meta of dirty) {
      if (meta.deleted) {
        changes.push({ table: meta.table, id: meta.id, updatedAt: meta.updatedAt, deleted: true, data: null });
        sentMetas.push(meta);
        continue;
      }
      const record = (await d.table(meta.table).get(meta.id)) as Record<string, unknown> | undefined;
      if (!record) continue; // gone since the scan: the next scan turns it into a deletion
      changes.push({ table: meta.table, id: meta.id, updatedAt: meta.updatedAt, deleted: false, data: record });
      sentMetas.push(meta);
    }
    if (changes.length === 0) return sent;
    await send(token, changes);
    // Mark them done, unless the record changed again while the request was in flight.
    await d.transaction("rw", d.syncMeta, async () => {
      for (const sentMeta of sentMetas) {
        const now = await d.syncMeta.get(sentMeta.k);
        if (now && now.hash === sentMeta.hash && now.updatedAt === sentMeta.updatedAt) await d.syncMeta.put({ ...now, dirty: false });
      }
    });
    sent += changes.length;
  }
  return sent;
}

export interface PullResult {
  applied: number;
  /** Records from the server that were malformed or older than the local copy, and were left out. */
  skipped: number;
  reminderUpserts: boolean;
  deletedReminderIds: string[];
}

/** Fetch what changed on the server since last time and apply it. */
export async function pull(d: PersonalOSDB, token: string, fetchPage: Fetch = api.syncPull): Promise<PullResult> {
  const result: PullResult = { applied: 0, skipped: 0, reminderUpserts: false, deletedReminderIds: [] };
  let cursor = Number(await getSetting(d, "syncCursor")) || 0;
  for (let round = 0; round < 1000; round++) {
    const page = await fetchPage(token, cursor);
    await d.transaction("rw", [...syncTables(d), d.syncMeta], async () => {
      for (const change of page.changes) {
        if (!(SYNC_TABLES as readonly string[]).includes(change.table)) {
          result.skipped++;
          continue;
        }
        const table = change.table as SyncTable;
        const k = keyOf(table, change.id);
        if (table === "settings" && DEVICE_ONLY.has(change.id)) {
          result.skipped++;
          continue;
        }
        const meta = await d.syncMeta.get(k);
        if (meta?.dirty && meta.updatedAt > change.updatedAt) {
          result.skipped++; // this phone changed it later: that version will be sent
          continue;
        }
        if (change.deleted) {
          await d.table(table).delete(change.id);
          await d.syncMeta.put({ k, table, id: change.id, hash: "", updatedAt: change.updatedAt, dirty: false, deleted: true });
          if (table === "reminders") result.deletedReminderIds.push(change.id);
        } else {
          if (!isValidRecord(table, change.id, change.data)) {
            result.skipped++; // never store what the rules don't allow
            continue;
          }
          await d.table(table).put(change.data);
          await d.syncMeta.put({ k, table, id: change.id, hash: fingerprint(change.data), updatedAt: change.updatedAt, dirty: false, deleted: false });
          if (table === "reminders") result.reminderUpserts = true;
        }
        result.applied++;
      }
      if (page.cursor !== cursor) await d.settings.put({ key: "syncCursor", value: page.cursor });
    });
    cursor = page.cursor;
    if (!page.more) break;
  }
  return result;
}

// --- A whole run, and what the screen shows --------------------------------------------

export type SyncStatus = "off" | "syncing" | "synced" | "offline" | "signed-out" | "other-account" | "error";
export interface SyncState {
  status: SyncStatus;
  lastSyncAt: number | null;
  message: string | null;
}

let state: SyncState = { status: "off", lastSyncAt: null, message: null };
const listeners = new Set<() => void>();
function setState(next: Partial<SyncState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
export const getSyncState = () => state;
export function subscribeSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface SyncHooks {
  /** Reminders also reach the server through their own channel (for notifications); tell it what sync changed. */
  afterPull?: (result: PullResult) => Promise<void>;
}

let running: Promise<SyncState> | null = null;

/** Run sync once. Safe to call from anywhere, any number of times: one run at a time. */
export function runSync(d: PersonalOSDB = defaultDb, hooks: SyncHooks = {}): Promise<SyncState> {
  if (!running) {
    running = doRun(d, hooks).finally(() => {
      running = null;
    });
  }
  return running;
}

async function doRun(d: PersonalOSDB, hooks: SyncHooks): Promise<SyncState> {
  if (!(await isEnabled(d))) {
    setState({ status: "off", message: null });
    return state;
  }
  const [token, email, account] = await Promise.all([getToken(d), getEmail(d), getSetting(d, "syncAccount")]);
  if (!token) {
    setState({ status: "signed-out", message: "Sign in to keep syncing." });
    return state;
  }
  if (email !== account) {
    // Someone else signed in on this device: never send one person's records to another's account.
    setState({ status: "other-account", message: "Sync was set up for a different account on this device." });
    return state;
  }
  setState({ status: "syncing", message: null });
  try {
    await scan(d);
    const pulled = await pull(d, token);
    if (hooks.afterPull && (pulled.reminderUpserts || pulled.deletedReminderIds.length)) await hooks.afterPull(pulled);
    await push(d, token);
    setState({ status: "synced", lastSyncAt: Date.now(), message: null });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) setState({ status: "signed-out", message: "Sign in again to keep syncing." });
    else if (error instanceof ApiError && error.transient) setState({ status: "offline", message: "Can't reach the server. It will try again." });
    else setState({ status: "error", message: error instanceof Error ? error.message : "Sync failed." });
  }
  return state;
}

// --- Turning it on and off ---------------------------------------------------------------

export interface CloudInfo {
  /** The server already holds records for this account. */
  hasData: boolean;
}

/** Look before choosing how to start: does the account already have records on the server? */
export async function inspectCloud(token: string, fetchPage: Fetch = api.syncPull): Promise<CloudInfo> {
  const page = await fetchPage(token, 0);
  return { hasData: page.changes.length > 0 };
}

export type StartMode =
  /** The server is empty (or you want both): send what is here, and bring in what is there. This phone wins conflicts. */
  | "merge"
  /** The server's data replaces what is here. A copy of this phone's data is kept first. */
  | "replace";

export async function enableSync(d: PersonalOSDB, email: string, mode: StartMode, hooks: SyncHooks = {}): Promise<SyncState> {
  if (mode === "replace") {
    // Keep what this phone has, in case the cloud turns out to be the wrong data.
    const safety = JSON.stringify(await exportBackup(d));
    await d.transaction("rw", [...syncTables(d), d.syncMeta], async () => {
      await d.settings.put({ key: "preSyncBackup", value: safety });
      for (const table of SYNC_TABLES) {
        if (table === "settings") {
          await d.settings.filter((s) => !DEVICE_ONLY.has(s.key)).delete();
        } else {
          await d.table(table).clear();
        }
      }
    });
  }
  await d.transaction("rw", [d.settings, d.syncMeta], async () => {
    await d.syncMeta.clear();
    await d.settings.bulkPut([
      { key: "syncCursor", value: 0 },
      { key: "syncAccount", value: email },
      { key: "syncEnabled", value: 1 },
    ]);
  });
  return runSync(d, hooks);
}

/** Stop syncing on this device. Records on this phone and on the server are left as they are. */
export async function disableSync(d: PersonalOSDB = defaultDb): Promise<void> {
  await d.transaction("rw", [d.settings, d.syncMeta], async () => {
    await d.syncMeta.clear();
    await d.settings.bulkDelete(["syncEnabled", "syncAccount", "syncCursor"]);
  });
  setState({ status: "off", message: null });
}

/** Put back what this phone had before it was replaced by the cloud's data. */
export async function restorePreSync(d: PersonalOSDB = defaultDb): Promise<boolean> {
  const text = await getSetting(d, "preSyncBackup");
  if (typeof text !== "string") return false;
  await restoreBackup(d, parseBackup(text));
  await d.settings.delete("preSyncBackup");
  return true;
}

export async function hasPreSyncCopy(d: PersonalOSDB = defaultDb): Promise<boolean> {
  return typeof (await getSetting(d, "preSyncBackup")) === "string";
}

export const discardPreSyncCopy = (d: PersonalOSDB = defaultDb) => d.settings.delete("preSyncBackup");
