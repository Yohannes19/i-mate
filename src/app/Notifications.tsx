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
import { Sheet } from "./Sheet";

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
  const [pairing, setPairing] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!status || status.support === "not-configured") return null;

  const on = status.permission === "granted" && status.paired && status.subscribed;

  async function turnOn(code: string | null) {
    setBusy(true);
    setMessage(null);
    const result = await enableNotifications(code);
    if (result.ok) {
      await queueAllForSync(); // send existing reminders to the server
      void flushOutbox();
      setPairing(false);
    } else {
      setMessage({ kind: "error", text: result.message });
      if (result.reason === "denied") setPairing(false);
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
            <button
              type="button"
              disabled={busy}
              className={PRIMARY}
              // No `await` before this: Safari only allows the permission prompt straight from
              // the tap. Whether the device is paired is already known from `status`.
              onClick={() => (status.paired ? void turnOn(null) : setPairing(true))}
            >
              Turn on notifications
            </button>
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

      {pairing && <PairingSheet busy={busy} onSubmit={turnOn} error={message?.kind === "error" ? message.text : null} onClose={() => setPairing(false)} />}
    </section>
  );
}

function PairingSheet({
  busy,
  error,
  onSubmit,
  onClose,
}: {
  busy: boolean;
  error: string | null;
  onSubmit: (code: string) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  return (
    <Sheet title="Pair this device" onClose={onClose}>
      <form
        className="space-y-4 px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(code);
        }}
      >
        <p className="text-base text-ink-soft">
          This links your phone to your personalOS server, so it can send reminders. You need the pairing code once per device.
        </p>
        <div>
          <label htmlFor="pairing-code" className="text-base font-medium">
            Pairing code
          </label>
          <input
            id="pairing-code"
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={error ? true : undefined}
            className="num mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || !code.trim()} className={`${PRIMARY} h-14 w-full text-lg disabled:opacity-60`}>
          {busy ? "Connecting…" : "Pair and turn on"}
        </button>
      </form>
    </Sheet>
  );
}
