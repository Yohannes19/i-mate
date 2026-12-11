import Dexie from "dexie";
import { db } from "@/core/db";
import { enqueueDelete } from "@/core/outbox";
import { runSync, type SyncHooks } from "@/core/sync";
import { queueAllForSync } from "@/modules/reminders/repo";

/** Reminders also reach the server through their own channel (that is what fires notifications
 * while the app is closed), so when sync changes a reminder here, tell that channel too. */
export const syncHooks: SyncHooks = {
  afterPull: async ({ deletedReminderIds, reminderUpserts }) => {
    for (const id of deletedReminderIds) await enqueueDelete(id);
    if (reminderUpserts) await queueAllForSync();
  },
};

/** Run sync when something could have changed: the app opens, it comes back online or into view, a
 * record is edited here, and once a minute while it is open. Does nothing unless sync is turned on. */
export function startSync(): void {
  const go = () => void runSync(db, syncHooks).catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(go, 700); // a burst of edits becomes one run
  };
  // Fires for every write to the local database, including ones another tab makes. A run that finds
  // nothing to do writes nothing, so this settles instead of looping.
  Dexie.on("storagemutated", soon);
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") go();
  });
  setInterval(() => {
    if (document.visibilityState === "visible") go();
  }, 60_000);
  go();
}
