import { useCallback, useEffect, useState } from "react";
import { flushOutbox } from "@/core/outbox";
import {
  disableNotifications,
  enableNotifications,
  readStatus,
  sendTestNotification,
  type NotificationStatus,
} from "@/core/push";
import { queueAllForSync } from "@/modules/reminders/repo";
import { AccountSheet } from "./Account";
import { useAccountEmail } from "./useAccount";

const BUTTON = "inline-flex h-12 items-center justify-center rounded-lg px-5 text-base font-semibold";
const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:bg-primary-hover`;
const QUIET = `${BUTTON} border border-control hover:bg-canvas`;

function useNotificationStatus() {
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const refresh = useCallback(async () => setStatus(await readStatus()), []);
  useEffect(() => {
    // Read the state once, when the screen opens (the setState happens after an async read).
    void readStatus().then(setStatus);
  }, []);
  return { status, refresh };
}

/** Turn notifications on or off, and say clearly what is going on. Used on the
 * Reminders screen and in Settings. */
export function NotificationPanel() {
  const { status, refresh } = useNotificationStatus();
  const [signingIn, setSigningIn] = useState(false);
  const account = useAccountEmail();
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Signing in or out changes what this panel can do, so read the state again.
  useEffect(() => {
    void refresh();
  }, [account, refresh]);

  if (!status || status.support === "not-configured") return null;

  const on = status.permission === "granted" && status.signedIn && status.subscribed;

  async function turnOn() {
    setBusy(true);
    setMessage(null);
    const result = await enableNotifications();
    if (result.ok) {
      await queueAllForSync(); // send existing reminders to the server
      void flushOutbox();
    } else {
      setMessage({ kind: "error", text: result.message });
    }
    setBusy(false);
    await refresh();
  }

  async function sendTest() {
    setBusy(true);
    const result = await sendTestNotification();
    setMessage(
      result.ok
        ? { kind: "ok", text: "Sent. It should reach this phone within a few seconds." }
        : { kind: "error", text: result.message },
    );
    setBusy(false);
    await refresh();
  }

  return (
    <section aria-label="Notifications" className="rounded-xl border border-rule bg-surface p-5">
      <h2 className="scoreboard text-3xl">Notifications</h2>
      <div className="mt-3 space-y-3 text-base">
        {status.support === "needs-install" && (
          <>
            <p>On iPhone, reminders can only reach you through the installed app.</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Tap the Share button in Safari&rsquo;s toolbar.</li>
              <li>Choose &ldquo;Add to Home Screen&rdquo;.</li>
              <li>Open personalOS from the new icon, then come back here.</li>
            </ol>
          </>
        )}

        {status.support === "unsupported" && (
          <p>This browser can&rsquo;t show notifications. Try Chrome or Edge, or Safari on iPhone with the app installed.</p>
        )}

        {status.support === "ready" && status.permission === "denied" && (
          <p>
            Notifications are blocked for personalOS. Allow them in your phone&rsquo;s settings (iPhone: Settings,
            Notifications, personalOS), then return here.
          </p>
        )}

        {status.support === "ready" && status.permission !== "denied" && !on && (
          <>
            <p>
              Turn on notifications and reminders reach you even when the app is closed. Only each reminder&rsquo;s title and
              time are stored on the server; your expenses and workouts stay on this phone.
            </p>
            {status.signedIn ? (
              <button
                type="button"
                disabled={busy}
                className={PRIMARY}
                // No `await` before this: Safari only allows the permission prompt straight from the tap.
                onClick={() => void turnOn()}
              >
                Turn on notifications
              </button>
            ) : (
              <>
                <p className="text-ink-soft">This needs an account, so the server knows whose reminders to send.</p>
                <button type="button" className={PRIMARY} onClick={() => setSigningIn(true)}>
                  Sign in to turn on notifications
                </button>
              </>
            )}
          </>
        )}

        {on && (
          <>
            <p role="status">&#10003; Notifications are on for this device.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={busy} className={QUIET} onClick={() => void sendTest()}>
                Send me a test
              </button>
              <button
                type="button"
                disabled={busy}
                className={QUIET}
                onClick={async () => {
                  await disableNotifications();
                  setMessage({ kind: "ok", text: "Notifications are off for this device." });
                  await refresh();
                }}
              >
                Turn off
              </button>
            </div>
          </>
        )}

        {message && (
          <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-accent" : ""}>
            {message.text}
          </p>
        )}
      </div>

      {signingIn && <AccountSheet onClose={() => setSigningIn(false)} />}
    </section>
  );
}
