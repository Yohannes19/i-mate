import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, ApiError, getToken, type AdminStats } from "@/core/api";

type State =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "unavailable" } // not an admin (the server answers 404 on purpose)
  | { kind: "error"; message: string }
  | { kind: "ready"; stats: AdminStats };

const CARD = "rounded-xl border border-rule bg-surface p-4";

function Figure({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className={CARD}>
      <dt className="text-base text-ink-soft">{label}</dt>
      <dd className="num mt-1 text-4xl font-medium">{value}</dd>
      {note && <dd className="mt-1 text-sm text-ink-soft">{note}</dd>}
    </div>
  );
}

async function fetchState(): Promise<State> {
  const token = await getToken();
  if (!token) return { kind: "signed-out" };
  try {
    return { kind: "ready", stats: await api.adminStats(token) };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return { kind: "unavailable" };
    return { kind: "error", message: error instanceof ApiError ? error.message : "Something went wrong." };
  }
}

/** The owner's numbers: how many accounts, who is active, who is using the AI. It is not
 * linked from anywhere; the server decides who may see it, so for everyone else it just
 * says it isn't available. */
export function Admin() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchState().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function reload() {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  return (
    <>
      <h1 className="scoreboard text-5xl">Admin</h1>

      {state.kind === "loading" && <p className="mt-3 text-lg text-ink-soft">Loading&hellip;</p>}

      {state.kind === "signed-out" && (
        <p className="mt-3 text-lg">
          You&rsquo;re not signed in. <Link to="/settings" className="underline underline-offset-4">Sign in from Settings</Link>.
        </p>
      )}

      {state.kind === "unavailable" && <p className="mt-3 text-lg text-ink-soft">This page isn&rsquo;t available for your account.</p>}

      {state.kind === "error" && (
        <>
          <p role="alert" className="mt-3 text-lg text-accent">{state.message}</p>
          <button type="button" onClick={reload} className="mt-3 h-12 rounded-lg border border-control px-5 text-base font-semibold hover:bg-canvas">
            Try again
          </button>
        </>
      )}

      {state.kind === "ready" && <Stats stats={state.stats} onRefresh={reload} />}
    </>
  );
}

function Stats({ stats, onRefresh }: { stats: AdminStats; onRefresh: () => void }) {
  const { users, devices, ai } = stats;
  return (
    <>
      <p className="mt-1 text-base text-ink-soft">
        As of {new Date(stats.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Accounts and counts only: no expenses, workouts or journal text ever reach the server.
      </p>

      <section aria-labelledby="admin-users" className="mt-6">
        <h2 id="admin-users" className="scoreboard text-3xl">Accounts</h2>
        <dl className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3">
          <Figure label="Accounts" value={users.total} />
          <Figure label="New this week" value={users.newLast7Days} />
          <Figure label="Active this week" value={users.activeLast7Days} note="Opened the app while signed in" />
          <Figure label="Devices" value={devices.total} />
          <Figure label="With notifications" value={devices.withNotifications} />
        </dl>
      </section>

      <section aria-labelledby="admin-ai" className="mt-8">
        <h2 id="admin-ai" className="scoreboard text-3xl">AI use</h2>
        <p className="num mt-1 text-lg">
          {ai.callsToday} model calls today <span className="text-ink-soft">(limit {ai.dailyLimit} per person per day)</span>
        </p>

        <table className="mt-3 w-full rounded-xl border border-rule bg-surface text-left text-base">
          <caption className="sr-only">Model calls per day, last 7 days</caption>
          <thead>
            <tr className="border-b border-rule text-ink-soft">
              <th scope="col" className="px-4 py-2 font-medium">Day (UTC)</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Calls</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">People</th>
            </tr>
          </thead>
          <tbody className="num">
            {ai.last7Days.length === 0 ? (
              <tr><td colSpan={3} className="px-4 py-3 text-ink-soft">No AI calls in the last 7 days.</td></tr>
            ) : (
              ai.last7Days.map((d) => (
                <tr key={d.day} className="border-t border-rule first:border-t-0">
                  <th scope="row" className="px-4 py-2 font-normal">{d.day}</th>
                  <td className="px-4 py-2 text-right">{d.calls}</td>
                  <td className="px-4 py-2 text-right">{d.users}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <h3 className="scoreboard mt-6 text-2xl">Heaviest users today</h3>
        {ai.topToday.length === 0 ? (
          <p className="mt-2 text-base text-ink-soft">Nobody has used the AI today.</p>
        ) : (
          <ol className="mt-2 rounded-xl border border-rule bg-surface px-4">
            {ai.topToday.map((u) => (
              <li key={u.email} className="flex items-baseline justify-between gap-3 border-t border-rule py-2 first:border-t-0">
                <span className="min-w-0 truncate text-base">{u.email}</span>
                <span className="num shrink-0 text-base">{u.calls}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <button type="button" onClick={onRefresh} className="mt-8 h-12 rounded-lg border border-control px-5 text-base font-semibold hover:bg-canvas">
        Refresh
      </button>
    </>
  );
}
