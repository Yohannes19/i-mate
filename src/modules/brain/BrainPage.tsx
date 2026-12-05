import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { API_URL, getToken } from "@/core/api";
import { db } from "@/core/db";
import { useToday } from "@/core/useToday";
import { collectDigests } from "../insights";
import { listTools } from "../tools";
import { runAgent, type Step } from "./agent";
import { callCloudModel, CloudError, isCloudOn, setCloud } from "./cloud";
import { computePatterns } from "./correlate";
import { localAnswer, SUGGESTIONS } from "./engine";

interface Message {
  id: number;
  role: "you" | "brain";
  text: string;
  /** Who answered: this phone's rules, or Gemini in the cloud. Always shown. */
  source?: "phone" | "gemini";
  note?: string;
  /** The lookups Gemini asked this phone to make, shown under its answer. */
  steps?: Step[];
}

const QUESTION_MAX = 500;

export function BrainPage() {
  const today = useToday();
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [patterns, setPatterns] = useState<string[]>([]);
  const nextId = useRef(1);

  const storedCloud = useLiveQuery(() => isCloudOn(), []);
  // The switch moves the instant it is tapped; saving it takes a moment longer.
  const [chosenCloud, setChosenCloud] = useState<boolean | null>(null);
  const cloudOn = chosenCloud ?? storedCloud;
  const signedIn = useLiveQuery(async () => (await getToken()) !== null, []);
  // Re-read the modules when any table changes, so "what I can see" is never stale.
  const version = useLiveQuery(
    async () => (await Promise.all([db.expenses.count(), db.workouts.count(), db.journal.count(), db.reminders.count()])).join(","),
    [],
  );
  useEffect(() => {
    let current = true;
    void computePatterns(today).then((p) => {
      if (current) setPatterns(p);
    });
    return () => {
      current = false;
    };
  }, [today, version]);

  const cloudAvailable = Boolean(API_URL);

  async function ask(text: string) {
    const q = text.trim().slice(0, QUESTION_MAX);
    if (!q || busy) return;
    setQuestion("");
    setBusy(true);
    const mine: Message = { id: nextId.current++, role: "you", text: q };
    let reply: Message;
    // Read fresh, not from state: the answer must reflect this very moment.
    const local = async (note?: string): Promise<Message> => {
      const [digests, found] = await Promise.all([collectDigests(today), computePatterns(today)]);
      return { id: nextId.current++, role: "brain", text: localAnswer(q, digests, found), source: "phone", note };
    };
    if (cloudOn && cloudAvailable) {
      try {
        // Gemini may ask THIS phone to look things up; only those results are sent back to it.
        const result = await runAgent(q, { callModel: callCloudModel, ctx: { today, now: Date.now(), db } });
        reply = { id: nextId.current++, role: "brain", text: result.answer, source: "gemini", steps: result.steps };
      } catch (error) {
        const why = error instanceof CloudError ? error.message : "Something went wrong.";
        reply = await local(`Gemini couldn't answer: ${why} Answered on this phone instead.`);
      }
    } else {
      reply = await local();
    }
    setMessages((m) => [...m, mine, reply]);
    setBusy(false);
  }

  return (
    <>
      <h1 className="scoreboard text-5xl">Brain</h1>
      <p className="mt-2 text-lg text-ink-soft">Ask across all your modules at once.</p>

      <section aria-label="How answers are made" className="mt-5 rounded-xl border border-rule bg-surface p-4 text-base">
        <p>
          <strong>{cloudOn && cloudAvailable ? "Gemini (cloud)" : "On this phone, no AI model"}</strong>
          {cloudOn && cloudAvailable ? " writes the answers. When it needs your data it asks this phone to look it up, using the tools listed at the bottom of this page." : ": answers come from simple rules over your modules. Nothing leaves this phone."}
        </p>
        {cloudAvailable && (
          <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3">
            <input type="checkbox" className="h-6 w-6" checked={cloudOn === true} onChange={(e) => {
                setChosenCloud(e.target.checked);
                void setCloud(e.target.checked);
              }} />
            Ask Gemini in the cloud for smarter answers
          </label>
        )}
        {cloudOn && signedIn === false && (
          <p className="mt-2 text-ink-soft">
            You&rsquo;re not signed in. <Link to="/settings" className="underline underline-offset-4">Sign in from Settings</Link>, then ask again.</p>
        )}
        {cloudOn && (
          <p className="mt-2 text-ink-soft">
            Your question goes to your server, which asks Google&rsquo;s Gemini. Gemini sees only your question, today&rsquo;s date and the
            results of the lookups it asks for, and each answer shows exactly what was looked up. Lookups only read: nothing can be
            changed. On Google&rsquo;s free tier, Google&rsquo;s terms may allow it to use this text to improve its products, so keep the
            switch off if that matters to you.
          </p>
        )}
      </section>

      {patterns.length > 0 && (
        <section aria-label="Patterns" className="mt-5 rounded-xl border border-rule bg-surface p-4">
          <h2 className="scoreboard text-3xl">Patterns</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-base">
            {patterns.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      <div role="log" aria-label="Conversation" aria-live="polite" className="mt-5 space-y-3">
        {messages.map((m) => (
          <div key={m.id} className={m.role === "you" ? "ml-8 rounded-2xl bg-primary px-4 py-3 text-on-primary" : "mr-4 rounded-2xl border border-rule bg-surface px-4 py-3"}>
            <p className="sr-only">{m.role === "you" ? "You asked" : m.source === "gemini" ? "Gemini answered" : "Answered on this phone"}</p>
            <p className="whitespace-pre-wrap text-lg">{m.text}</p>
            {m.role === "brain" && (
              <p className="mt-2 text-sm text-ink-soft" aria-hidden="true">
                {m.source === "gemini" ? "Gemini (cloud)" : "On this phone"}
              </p>
            )}
            {m.note && <p className="mt-1 text-sm text-accent">{m.note}</p>}
            {m.steps && m.steps.length > 0 && (
              <details className="mt-2">
                <summary className="flex min-h-12 cursor-pointer items-center text-base font-medium">
                  Looked up {m.steps.length} {m.steps.length === 1 ? "thing" : "things"}
                </summary>
                <ol className="space-y-2 pb-1">
                  {m.steps.map((step, i) => (
                    <li key={i} className="rounded-lg bg-canvas p-3 text-sm">
                      <p className="num font-medium">
                        {step.tool}({Object.entries(step.args).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")})
                      </p>
                      <pre className="mt-1 whitespace-pre-wrap break-words text-ink-soft">
                        {(step.ok ? JSON.stringify(step.value, null, 1) : `Error: ${step.error}`).slice(0, 700)}
                      </pre>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        ))}
        {busy && <p className="text-base text-ink-soft">Thinking&hellip;</p>}
      </div>

      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <label htmlFor="brain-question" className="text-base font-medium">
          Ask a question
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="brain-question"
            autoComplete="off"
            maxLength={QUESTION_MAX}
            placeholder="How is my week going?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            className="block h-14 min-w-0 flex-1 rounded-lg border border-control bg-surface px-4 text-lg"
          />
          <button type="submit" disabled={busy || !question.trim()} className="h-14 shrink-0 rounded-lg bg-primary px-5 text-lg font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60">
            Ask
          </button>
        </div>
      </form>

      <ul className="mt-3 flex flex-wrap gap-2" aria-label="Suggestions">
        {SUGGESTIONS.map((s) => (
          <li key={s}>
            <button type="button" onClick={() => void ask(s)} disabled={busy} className="min-h-12 rounded-full border border-control px-4 text-left text-base hover:bg-canvas">
              {s}
            </button>
          </li>
        ))}
      </ul>

      <details className="mt-6 rounded-xl border border-rule bg-surface px-4">
        <summary className="flex min-h-14 cursor-pointer items-center text-base font-medium">What the Brain can look up</summary>
        <p className="text-base text-ink-soft">
          In cloud mode these are the only things Gemini can ask this phone for. They only read your data, and notes and journal text are
          never returned.
        </p>
        <ul className="mb-4 mt-3 space-y-3">
          {listTools().map((tool) => (
            <li key={tool.name} className="rounded-lg bg-canvas p-3 text-sm">
              <p className="num font-medium">{tool.name}</p>
              <p className="text-ink-soft">{tool.description}</p>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
