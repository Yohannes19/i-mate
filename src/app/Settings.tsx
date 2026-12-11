import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useId, useState, type ReactNode } from "react";
import { backupFileName, exportBackup, parseBackup, restoreBackup, type Backup } from "@/core/backup";
import { db } from "@/core/db";
import { isIOS, useInstallPrompt } from "@/core/device";
import { AccountPanel } from "./Account";
import { NotificationPanel } from "./Notifications";
import { SyncPanel } from "./SyncPanel";

const BUTTON =
  "inline-flex h-12 items-center justify-center rounded-lg px-5 text-base font-semibold";
const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:bg-primary-hover`;
const QUIET = `${BUTTON} border border-control hover:bg-canvas`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-8 rounded-xl border border-rule bg-surface p-5">
      <h2 id={id} className="scoreboard text-3xl">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-base">{children}</div>
    </section>
  );
}

export function Settings() {
  return (
    <>
      <h1 className="scoreboard text-5xl">Settings</h1>
      <InstallSection />
      <div className="mt-8">
        <AccountPanel />
      </div>
      <div className="mt-8">
        <NotificationPanel />
      </div>
      <SyncPanel />
      <DataSection />
      <p className="mt-8 text-sm text-ink-soft">
        personalOS keeps your data on this device. If you sign in, reminder titles and times, and the questions you ask the Brain in cloud mode, go to your server. If you also turn on sync, your records are stored under your account there too.
      </p>
    </>
  );
}

function InstallSection() {
  const { installed, canPrompt, install } = useInstallPrompt();
  return (
    <Section title="Install">
      {installed ? (
        <p role="status">&#10003; Installed. It opens from your home screen and works offline.</p>
      ) : canPrompt ? (
        <>
          <p>Add personalOS to your home screen. It then opens like any app and works offline.</p>
          <button type="button" className={PRIMARY} onClick={install}>
            Install app
          </button>
        </>
      ) : isIOS() ? (
        <ol className="list-decimal space-y-1 pl-5">
          <li>Tap the Share button in Safari&rsquo;s toolbar.</li>
          <li>Choose &ldquo;Add to Home Screen&rdquo;.</li>
          <li>Open personalOS from the new icon.</li>
        </ol>
      ) : (
        <p>
          Open your browser&rsquo;s menu and choose &ldquo;Install app&rdquo; or &ldquo;Add to Home
          screen&rdquo;.
        </p>
      )}
    </Section>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Everything a backup holds, in words: "2 expenses, 1 workout, 3 journal entries". Empty kinds are left out. */
function describe(b: Pick<Backup, "expenses" | "workouts" | "reminders" | "journal" | "planDays" | "subscriptions" | "medications">): string {
  const parts = [
    b.expenses.length && plural(b.expenses.length, "expense"),
    b.workouts.length && plural(b.workouts.length, "workout"),
    b.reminders.length && plural(b.reminders.length, "reminder"),
    b.journal.length && plural(b.journal.length, "journal entry", "journal entries"),
    b.planDays.length && plural(b.planDays.length, "plan day"),
    b.subscriptions.length && plural(b.subscriptions.length, "subscription"),
    b.medications.length && plural(b.medications.length, "medication"),
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "no data";
}

function DataSection() {
  const counts = useLiveQuery(async () => ({
    expenses: await db.expenses.count(),
    workouts: await db.workouts.count(),
    reminders: await db.reminders.count(),
    journal: await db.journal.count(),
    subscriptions: await db.subscriptions.count(),
    medications: await db.medications.count(),
  }));
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState<Backup | null>(null);

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  async function makePersistent() {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    setPersisted(granted);
  }

  async function exportData() {
    const backup = await exportBackup(db);
    const file = new File([JSON.stringify(backup, null, 2)], backupFileName(), {
      type: "application/json",
    });
    // On a phone, the share sheet is how a file reaches Files, email or iCloud.
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "personalOS backup" });
        setMessage({ kind: "ok", text: "Backup shared." });
        return;
      } catch (error) {
        if ((error as Error).name === "AbortError") return; // person closed the sheet
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
    setMessage({ kind: "ok", text: `Saved ${file.name}.` });
  }

  async function chooseFile(file: File | undefined) {
    setMessage(null);
    if (!file) return;
    try {
      setPending(parseBackup(await file.text()));
    } catch (error) {
      setPending(null);
      setMessage({ kind: "error", text: (error as Error).message });
    }
  }

  async function replaceEverything() {
    if (!pending) return;
    await restoreBackup(db, pending);
    setMessage({
      kind: "ok",
      text: `Restored ${describe(pending)}.`,
    });
    setPending(null);
  }

  return (
    <Section title="Your data">
      <p>
        Stored on this device:{" "}
        <strong className="num">{counts?.expenses ?? 0}</strong> expenses,{" "}
        <strong className="num">{counts?.workouts ?? 0}</strong> workouts,{" "}
        <strong className="num">{counts?.reminders ?? 0}</strong> reminders,{" "}
        <strong className="num">{counts?.journal ?? 0}</strong> journal entries,{" "}
        <strong className="num">{counts?.subscriptions ?? 0}</strong> subscriptions,{" "}
        <strong className="num">{counts?.medications ?? 0}</strong> medications.
      </p>
      <p className="text-ink-soft">
        There is no copy anywhere else. If this phone is lost or its browser data is cleared,
        a backup file is the only way to get your data back. Save one now and then.
      </p>

      <div className="flex flex-wrap gap-3">
        <button type="button" className={PRIMARY} onClick={exportData}>
          Save a backup
        </button>
        <label className={`${QUIET} cursor-pointer focus-within:outline focus-within:outline-[3px]`}>
          Restore from a backup
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => {
              void chooseFile(e.target.files?.[0]);
              e.target.value = ""; // allow choosing the same file again
            }}
          />
        </label>
      </div>

      {pending && (
        <div role="group" aria-label="Confirm restore" className="rounded-lg border border-accent p-4">
          <p className="font-semibold">Replace everything on this device with this backup?</p>
          <p className="mt-1 text-ink-soft">
            The backup has {describe(pending)}. Everything on this device now will be removed,
            and that can&rsquo;t be undone.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" autoFocus className={QUIET} onClick={() => setPending(null)}>
              Keep my data
            </button>
            <button
              type="button"
              className={`${BUTTON} bg-accent text-surface`}
              onClick={() => void replaceEverything()}
            >
              Replace everything
            </button>
          </div>
        </div>
      )}

      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-accent" : ""}>
          {message.text}
        </p>
      )}

      <div className="tear pt-3">
        {persisted ? (
          <p>&#10003; Your browser has promised not to clear this data automatically.</p>
        ) : (
          <>
            <p className="text-ink-soft">
              Browsers may clear a site&rsquo;s data when the phone is short of space. Ask your
              browser to keep it.
            </p>
            <button type="button" className={`${QUIET} mt-3`} onClick={() => void makePersistent()}>
              Protect my data
            </button>
          </>
        )}
      </div>
    </Section>
  );
}
