import { ApiError, api, clearSession, getSession, type ReminderPayload } from "./api";
import { db as defaultDb, type OutboxItem, type PersonalOSDB } from "./db";

/** The outbox: changes that still have to reach the server.
 *
 * Writing to the local database always comes first and always succeeds, so the app
 * works offline. A change is then queued here and sent whenever possible: right
 * away if online, otherwise when the phone reconnects or the app next opens. If
 * the same reminder is changed several times while offline, only the LATEST change
 * is kept (sending the earlier ones would be wasted work, or worse, out of order). */

export async function enqueueUpsert(
  entityId: string,
  payload: ReminderPayload,
  d: PersonalOSDB = defaultDb,
): Promise<void> {
  await replaceQueued(entityId, { kind: "reminder.upsert", payload: JSON.stringify(payload) }, d);
}

export async function enqueueDelete(entityId: string, d: PersonalOSDB = defaultDb): Promise<void> {
  await replaceQueued(entityId, { kind: "reminder.delete", payload: "" }, d);
}

async function replaceQueued(
  entityId: string,
  change: Pick<OutboxItem, "kind" | "payload">,
  d: PersonalOSDB,
): Promise<void> {
  await d.transaction("rw", d.outbox, async () => {
    await d.outbox.where("entityId").equals(entityId).delete();
    await d.outbox.add({ ...change, entityId, attempts: 0, createdAt: Date.now() });
  });
  scheduleFlush(d);
}

export async function pendingCount(d: PersonalOSDB = defaultDb): Promise<number> {
  return d.outbox.count();
}

export type FlushResult =
  | { status: "idle" } // nothing to do (not signed in, or nothing queued)
  | { status: "done"; sent: number }
  | { status: "retry"; sent: number } // the network or server was unavailable
  | { status: "signed-out" }; // the server rejected this device's sign-in

let running: Promise<FlushResult> | null = null;

/** Send queued changes in order. Safe to call from anywhere, any number of times:
 * only one run happens at a time. */
export function flushOutbox(d: PersonalOSDB = defaultDb): Promise<FlushResult> {
  if (!running) {
    running = doFlush(d).finally(() => {
      running = null;
    });
  }
  return running;
}

async function doFlush(d: PersonalOSDB): Promise<FlushResult> {
  const session = await getSession(d);
  if (!session) return { status: "idle" };

  let sent = 0;
  for (;;) {
    const item = await d.outbox.orderBy("id").first();
    if (!item) return sent === 0 ? { status: "idle" } : { status: "done", sent };
    try {
      if (item.kind === "reminder.upsert") {
        await api.putReminder(session, item.entityId, JSON.parse(item.payload) as ReminderPayload);
      } else {
        await api.deleteReminder(session, item.entityId);
      }
      await d.outbox.delete(item.id!);
      sent++;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 401) {
        // The server doesn't recognise this device any more (re-paired elsewhere,
        // or the database was reset). Forget the stale token; keep the queue.
        await clearSession(d);
        return { status: "signed-out" };
      }
      if (error.transient) {
        await d.outbox.update(item.id!, { attempts: item.attempts + 1 });
        return { status: "retry", sent };
      }
      // A permanent refusal (e.g. the server rejected this one change): retrying
      // can never help and would block everything behind it. Drop it and go on.
      await d.outbox.delete(item.id!);
    }
  }
}

let flushTimer: ReturnType<typeof setTimeout> | undefined;
/** Flush soon, but coalesce a burst of edits into one run. */
function scheduleFlush(d: PersonalOSDB) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flushOutbox(d).catch(() => {}), 300);
}

/** Wire up the triggers that retry the outbox: app start, coming back online, and
 * returning to the app. Call once. */
export function startOutboxSync(): void {
  const go = () => void flushOutbox().catch(() => {});
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") go();
  });
  go();
}
