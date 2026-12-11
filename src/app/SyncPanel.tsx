import { useLiveQuery } from "dexie-react-hooks";
import { useId, useState, useSyncExternalStore } from "react";
import { api, getEmail, getToken } from "@/core/api";
import { db } from "@/core/db";
import { disableSync, discardPreSyncCopy, enableSync, getSyncState, hasPreSyncCopy, inspectCloud, isEnabled, restorePreSync, runSync, subscribeSync, type StartMode } from "@/core/sync";
import { syncHooks } from "./startSync";
import { useAccountEmail } from "./useAccount";

const BUTTON = "inline-flex h-12 items-center justify-center rounded-lg px-5 text-base font-semibold";
const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:bg-primary-hover disabled:opacity-60`;
const QUIET = `${BUTTON} border border-control hover:bg-canvas disabled:opacity-60`;
const DANGER = `${BUTTON} border border-accent text-accent disabled:opacity-60`;

const STATUS_TEXT: Record<string, string> = {
  syncing: "Syncing…",
  synced: "Up to date",
  offline: "Can't reach the server. It will try again.",
  "signed-out": "Sign in again to keep syncing.",
  "other-account": "Sync was set up for a different account on this device.",
  error: "Sync hit a problem.",
  off: "Starting…",
};

function ago(ms: number | null, now = Date.now()): string {
  if (ms === null) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 10) return " · just now";
  if (s < 60) return ` · ${s} seconds ago`;
  const m = Math.round(s / 60);
  return ` · ${m} ${m === 1 ? "minute" : "minutes"} ago`;
}

/** Keep your records under your account, so a new phone, or cleared browser data, doesn't lose them. */
export function SyncPanel() {
  const id = useId();
  const email = useAccountEmail();
  const enabled = useLiveQuery(() => isEnabled(), []);
  const hasCopy = useLiveQuery(() => hasPreSyncCopy(), []);
  const state = useSyncExternalStore(subscribeSync, getSyncState);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<string | null>(null); // set when the cloud already holds data
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function turnOn() {
    setBusy(true);
    setMessage(null);
    try {
      const token = await getToken();
      const account = await getEmail();
      if (!token || !account) throw new Error("Sign in first.");
      if ((await inspectCloud(token)).hasData) setChoice(account);
      else await enableSync(db, account, "merge", syncHooks);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function start(mode: StartMode) {
    if (!choice) return;
    setBusy(true);
    try {
      await enableSync(db, choice, mode, syncHooks);
      setChoice(null);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteCloud() {
    setBusy(true);
    setMessage(null);
    try {
      const token = await getToken();
      if (token) await api.syncDelete(token);
      await disableSync();
      setConfirmDelete(false);
      setMessage("Your synced records were removed from the server. Everything on this phone is untouched.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={id} className="mt-8 rounded-xl border border-rule bg-surface p-5">
      <h2 id={id} className="scoreboard text-3xl">
        Sync
      </h2>
      <div className="mt-3 space-y-3 text-base">
        {!email ? (
          <p className="text-ink-soft">Sign in to keep your data under your account, so it survives a lost phone or cleared browser data.</p>
        ) : enabled === false || enabled === undefined ? (
          choice ? (
            <div role="group" aria-label="Your account already has data in the cloud" className="space-y-3">
              <p>
                <strong>Your account already has data in the cloud.</strong> What should this phone do?
              </p>
              <button type="button" className={PRIMARY} disabled={busy} onClick={() => void start("replace")}>
                Use the cloud&rsquo;s data
              </button>
              <p className="text-sm text-ink-soft">Replaces what is on this phone. A copy is kept so you can put it back.</p>
              <button type="button" className={QUIET} disabled={busy} onClick={() => void start("merge")}>
                Combine both
              </button>
              <p className="text-sm text-ink-soft">Keeps everything from both. If the same item exists in both, this phone&rsquo;s version wins.</p>
              <button type="button" className={QUIET} disabled={busy} onClick={() => setChoice(null)}>
                Cancel
              </button>
            </div>
          ) : (
            <>
              <p>
                Keep your expenses, workouts, journal and everything else under your account, so a new phone, or cleared browser data, gets
                them back.
              </p>
              <p className="text-sm text-ink-soft">
                They are stored on your personalOS server, tied to your account, and are not encrypted there: whoever runs the server could
                read them. Turn it off and delete them any time.
              </p>
              <button type="button" className={PRIMARY} disabled={busy} onClick={() => void turnOn()}>
                {busy ? "Checking…" : "Turn on sync"}
              </button>
            </>
          )
        ) : (
          <>
            <p role="status" aria-live="polite">
              {state.status === "synced" && <span aria-hidden="true">&#10003; </span>}
              {STATUS_TEXT[state.status] ?? ""}
              {state.status === "synced" ? ago(state.lastSyncAt) : ""}
            </p>
            {state.message && state.status !== "synced" && <p className="text-sm text-ink-soft">{state.message}</p>}
            <p className="text-sm text-ink-soft">Your records are kept under {email} and follow you to any phone you sign in on.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className={QUIET} disabled={state.status === "syncing"} onClick={() => void runSync(db, syncHooks)}>
                Sync now
              </button>
              <button type="button" className={QUIET} onClick={() => void disableSync()}>
                Turn off sync
              </button>
            </div>
            {confirmDelete ? (
              <div role="group" aria-label="Confirm delete" className="space-y-3 rounded-lg border border-accent p-3">
                <p>Remove all your synced records from the server? Sync turns off. Everything on this phone stays.</p>
                <div className="flex gap-3">
                  <button type="button" className={QUIET} onClick={() => setConfirmDelete(false)}>
                    Keep them
                  </button>
                  <button type="button" className={DANGER} disabled={busy} onClick={() => void deleteCloud()}>
                    Delete cloud data
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className={DANGER} onClick={() => setConfirmDelete(true)}>
                Delete my cloud data
              </button>
            )}
          </>
        )}

        {hasCopy && (
          <div role="group" aria-label="Data from before sync" className="space-y-2 rounded-lg border border-rule p-3">
            <p>A copy of what this phone had before sync replaced it is still saved.</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className={QUIET}
                onClick={() => void restorePreSync().then((ok) => setMessage(ok ? "Put back what this phone had before." : null))}
              >
                Put it back
              </button>
              <button type="button" className={QUIET} onClick={() => void discardPreSyncCopy()}>
                Discard the copy
              </button>
            </div>
          </div>
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
