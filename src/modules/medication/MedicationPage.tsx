import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { PlusIcon } from "@/app/icons";
import { addDays } from "@/core/dates";
import type { Medication } from "@/core/db";
import { useToday } from "@/core/useToday";
import { listDoseLogs, listMedications, recordDose } from "./repo";
import { adherence, dosesLeftToday, takenToday } from "./stats";
import { MedicationSheet } from "./MedicationSheet";

export function MedicationPage() {
  const today = useToday();
  const meds = useLiveQuery(() => listMedications(), []);
  const logs = useLiveQuery(() => listDoseLogs(addDays(today, -6)), [today]);
  const [sheet, setSheet] = useState<{ med?: Medication } | null>(null);

  const ready = meds !== undefined && logs !== undefined;
  const taken = ready ? takenToday(logs, today) : new Map<string, number>();
  const left = ready ? dosesLeftToday(meds, logs, today) : 0;
  const week = ready ? adherence(meds, logs, today, 7) : null;
  const hasActive = ready && meds.some((m) => m.active);

  return (
    <>
      <h1 className="scoreboard text-5xl">Medication</h1>
      <p className="mt-2 text-lg text-ink-soft">
        {!hasActive ? "Tick off what you take, each day." : left === 0 ? "All done for today." : `${left} ${left === 1 ? "dose" : "doses"} left today`}
      </p>

      {week && week.percent !== null && (
        <section aria-label="Last 7 days" className="mt-6 rounded-2xl border border-rule bg-surface p-4">
          <p className="num scoreboard text-4xl">{week.percent}%</p>
          <p className="num mt-1 text-base text-ink-soft">
            {week.taken} of {week.expected} doses taken in the last 7 days
          </p>
        </section>
      )}

      {ready && meds.length > 0 && (
        <ul aria-label="Today" className="mt-6 space-y-3">
          {meds.map((m) => {
            const n = taken.get(m.id) ?? 0;
            const done = n >= m.perDay;
            return (
              <li key={m.id} className={`flex items-center gap-3 rounded-xl border border-rule bg-surface p-3 ${m.active ? "" : "opacity-70"}`}>
                <button type="button" data-press="none" onClick={() => setSheet({ med: m })} className="min-w-0 flex-1 rounded-lg p-1 text-left hover:bg-canvas">
                  <span className="block truncate text-lg font-medium">{m.name}</span>
                  <span className="num block text-base text-ink-soft">
                    {m.active ? `${n} of ${m.perDay} today` : "Paused"}
                    {m.dose ? ` · ${m.dose}` : ""}
                  </span>
                </button>
                {m.active &&
                  (done ? (
                    <button
                      type="button"
                      onClick={() => void recordDose(m, today, -1)}
                      aria-label={`Undo last dose of ${m.name}`}
                      className="h-14 shrink-0 rounded-lg border border-control px-4 text-base font-semibold hover:bg-canvas"
                    >
                      <span aria-hidden="true">&#10003; </span>Done
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void recordDose(m, today, 1)}
                      aria-label={`Take ${m.name}`}
                      className="h-14 shrink-0 rounded-lg bg-primary px-5 text-base font-semibold text-on-primary hover:bg-primary-hover"
                    >
                      Take
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={() => setSheet({})}
        className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-lg border border-control text-lg font-semibold hover:bg-canvas"
      >
        <PlusIcon />
        Add medication
      </button>

      {ready && meds.length === 0 && <p className="mt-6 text-center text-lg text-ink-soft">Nothing here yet. Add a pill or a vitamin you take regularly.</p>}

      {sheet && <MedicationSheet medication={sheet.med} onClose={() => setSheet(null)} />}
    </>
  );
}
