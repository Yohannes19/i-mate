import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { API_URL, getToken } from "@/core/api";
import { db } from "@/core/db";
import { useToday } from "@/core/useToday";
import { collectDigests, type Digest } from "../insights";
import { askCloud, isCloudOn, setCloud } from "./cloud";
import { computePatterns } from "./correlate";
import { buildContext, localAnswer, SUGGESTIONS } from "./engine";

interface Message {
  id: number;
  role: "you" | "brain";
  text: string;
  /** Who answered: this phone's rules, or Gemini in the cloud. Always shown. */
  source?: "phone" | "gemini";
  note?: string;
}

const QUESTION_MAX = 500;

export function BrainPage() {
  const today = useToday();
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [digests, setDigests] = useState<Digest[]>([]);
  const [patterns, setPatterns] = useState<string[]>([]);
  const nextId = useRef(1);

  const storedCloud = useLiveQuery(() => isCloudOn(), []);
  // The switch moves the instant it is tapped; saving it takes a moment longer.
  const [chosenCloud, setChosenCloud] = useState<boolean | null>(null);
  const cloudOn = chosenCloud ?? storedCloud;
  const paired = useLiveQuery(async () => (await getToken()) !== null, []);
  // Re-read the modules when any table changes, so "what I can see" is never stale.
  const version = useLiveQuery(
    async () => (await Promise.all([db.expenses.count(), db.workouts.count(), db.journal.count(), db.reminders.count()])).join(","),
    [],
  );
  useEffect(() => {
    let current = true;
    void Promise.all([collectDigests(today), computePatterns(today)]).then(([d, p]) => {
      if (current) {
        setDigests(d);
        setPatterns(p);
      }
    });
    return () => {
      current = false;
    };
  }, [today, version]);

  const context = buildContext(today, digests, patterns);
  const cloudAvailable = Boolean(API_URL);

  async function ask(text: string) {
    const q = text.trim().slice(0, QUESTION_MAX);
    if (!q || busy) return;
    setQuestion("");
    setBusy(true);
    const mine: Message = { id: nextId.current++, role: "you", text: q };
    // Read fresh, not from state: the answer must reflect this very moment.
    const [freshDigests, freshPatterns] = await Promise.all([collectDigests(today), computePatterns(today)]);
    let reply: Message;
    if (cloudOn && cloudAvailable) {
      const res = await askCloud(q, buildContext(today, freshDigests, freshPatterns));
      reply = res.ok
        ? { id: nextId.current++, role: "brain", text: res.text, source: "gemini" }
        : {
            id: nextId.current++,
            role: "brain",
            text: localAnswer(q, freshDigests, freshPatterns),
            source: "phone",
            note: `Gemini couldn't answer: ${res.message} Answered on this phone instead.`,
          };
    } else {
      reply = { id: nextId.current++, role: "brain", text: localAnswer(q, freshDigests, freshPatterns), source: "phone" };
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
          {cloudOn && cloudAvailable ? " writes the answers from the summary below." : ": answers come from simple rules over your modules. Nothing leaves this phone."}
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
        {cloudOn && paired === false && (
          <p className="mt-2 text-ink-soft">
            This device isn&rsquo;t paired with your server yet. <Link to="/reminders" className="underline underline-offset-4">Pair it from Reminders</Link>, then ask again.
          </p>
        )}
        {cloudOn && <p className="mt-2 text-ink-soft">Each question sends the summary under &ldquo;What the Brain can see&rdquo; plus your question to your server, which asks Google&rsquo;s Gemini. Nothing else is sent. On Google&rsquo;s free tier, Google&rsquo;s terms may allow it to use this text to improve its products, so keep the switch off if that matters to you.</p>}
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
        <summary className="flex min-h-14 cursor-pointer items-center text-base font-medium">What the Brain can see</summary>
        <p className="text-base text-ink-soft">This summary is all it knows. Journal text and expense notes are never included.</p>
        <pre className="mb-4 mt-3 overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-canvas p-3 text-sm">{context}</pre>
      </details>
    </>
  );
}
