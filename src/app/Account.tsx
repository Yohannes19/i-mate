import { useState } from "react";
import { API_URL } from "@/core/api";
import { signIn, signOut, signUp } from "@/core/account";
import { flushOutbox } from "@/core/outbox";
import { queueAllForSync } from "@/modules/reminders/repo";
import { Sheet } from "./Sheet";
import { useAccountEmail } from "./useAccount";

const BUTTON = "inline-flex h-12 items-center justify-center rounded-lg px-5 text-base font-semibold";
const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:bg-primary-hover`;
const QUIET = `${BUTTON} border border-control hover:bg-canvas`;
const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

/** Sign in, or create an account. Either way the device is registered with the server,
 * and reminders already on the phone are sent up so they can arrive while the app is closed. */
export function AccountSheet({ initial = "in", onClose }: { initial?: "in" | "up"; onClose: () => void }) {
  const [mode, setMode] = useState<"in" | "up">(initial);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [invite, setInvite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const creating = mode === "up";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = creating ? await signUp(email, password, invite) : await signIn(email, password);
    if (result.ok) {
      await queueAllForSync(); // reminders made before signing in
      void flushOutbox();
      onClose();
    } else {
      setError(result.message);
      setBusy(false);
    }
  }

  return (
    <Sheet title={creating ? "Create an account" : "Sign in"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 px-5 py-5" noValidate>
        <p className="text-base text-ink-soft">
          An account is needed for reminders that arrive while the app is closed, for the cloud AI, and for optional sync.
          Your expenses, workouts and journal stay on this phone unless you turn on sync in Settings.
        </p>
        <div>
          <label htmlFor="account-email" className="text-base font-medium">
            Email
          </label>
          <input
            id="account-email"
            type="email"
            autoFocus
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={FIELD}
          />
        </div>
        <div>
          <label htmlFor="account-password" className="text-base font-medium">
            Password
          </label>
          <input
            id="account-password"
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={creating ? "account-password-help" : undefined}
            className={FIELD}
          />
          {creating && (
            <p id="account-password-help" className="mt-1 text-base text-ink-soft">
              At least 10 characters.
            </p>
          )}
        </div>
        {creating && (
          <div>
            <label htmlFor="account-invite" className="text-base font-medium">
              Invite code
            </label>
            <input
              id="account-invite"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
              aria-describedby="account-invite-help"
              className={`${FIELD} num`}
            />
            <p id="account-invite-help" className="mt-1 text-base text-ink-soft">
              From whoever runs your server. It keeps strangers from making accounts.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={`${PRIMARY} h-14 w-full text-lg disabled:opacity-60`}>
          {busy ? "Please wait…" : creating ? "Create account" : "Sign in"}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode(creating ? "in" : "up");
            setError(null);
          }}
          className="inline-flex min-h-12 w-full items-center justify-center text-base underline underline-offset-4"
        >
          {creating ? "I already have an account" : "Create an account instead"}
        </button>
      </form>
    </Sheet>
  );
}

/** Account status and the way in or out. Shown in Settings. */
export function AccountPanel() {
  const email = useAccountEmail();
  const [sheet, setSheet] = useState<"in" | "up" | null>(null);
  if (!API_URL || email === undefined) return null;

  return (
    <section aria-label="Account" className="rounded-xl border border-rule bg-surface p-5">
      <h2 className="scoreboard text-3xl">Account</h2>
      <div className="mt-3 space-y-3 text-base">
        {email ? (
          <>
            <p>
              Signed in as <strong>{email}</strong>.
            </p>
            <p className="text-ink-soft">
              Only reminder titles and times, and the questions you ask the Brain in cloud mode, go to your server. Everything
              else stays on this phone.
            </p>
            <button type="button" onClick={() => void signOut()} className={QUIET}>
              Sign out
            </button>
          </>
        ) : (
          <>
            <p className="text-ink-soft">
              You don&rsquo;t need an account to use personalOS. Sign in to get reminders while the app is closed, and to use the
              cloud AI.
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => setSheet("in")} className={PRIMARY}>
                Sign in
              </button>
              <button type="button" onClick={() => setSheet("up")} className={QUIET}>
                Create an account
              </button>
            </div>
          </>
        )}
      </div>
      {sheet && <AccountSheet initial={sheet} onClose={() => setSheet(null)} />}
    </section>
  );
}
