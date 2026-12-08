import { useEffect, useId, useRef, useState } from "react";
import { Sheet } from "@/app/Sheet";
import { useToast } from "@/app/Toast";
import type { Medication } from "@/core/db";
import { addMedication, deleteMedication, DOSE_MAX, MAX_PER_DAY, NAME_MAX, restoreMedication, setActive, updateMedication } from "./repo";

const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg";

/** Add a medication, or edit/pause/delete one (pass `medication`). */
export function MedicationSheet({ medication, onClose }: { medication?: Medication; onClose: () => void }) {
  const toast = useToast();
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(medication?.name ?? "");
  const [dose, setDose] = useState(medication?.dose ?? "");
  const [perDay, setPerDay] = useState(medication?.perDay ?? 1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (medication) await updateMedication(medication.id, { name, dose, perDay });
      else await addMedication({ name, dose, perDay });
      toast({ message: `${medication ? "Updated" : "Added"} ${name.trim()}` });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    if (!medication) return;
    const removed = await deleteMedication(medication.id);
    onClose();
    if (removed) toast({ message: `Deleted ${removed.med.name} and its history`, actionLabel: "Undo", onAction: () => restoreMedication(removed) });
  }

  async function toggle() {
    if (!medication) return;
    await setActive(medication.id, !medication.active);
    toast({ message: medication.active ? `Paused ${medication.name}` : `Resumed ${medication.name}` });
    onClose();
  }

  return (
    <Sheet title={medication ? "Edit medication" : "Add medication"} onClose={onClose}>
      <form onSubmit={save} className="space-y-5 px-5 py-5" noValidate>
        <div>
          <label htmlFor={`${id}-name`} className="text-base font-medium">
            Name
          </label>
          <input ref={nameRef} id={`${id}-name`} value={name} maxLength={NAME_MAX} autoComplete="off" placeholder="Vitamin D" onChange={(e) => setName(e.target.value)} className={FIELD} />
        </div>
        <div>
          <label htmlFor={`${id}-dose`} className="text-base font-medium">
            Dose <span className="font-normal text-ink-soft">(optional)</span>
          </label>
          <input id={`${id}-dose`} value={dose} maxLength={DOSE_MAX} autoComplete="off" placeholder="1000 IU" onChange={(e) => setDose(e.target.value)} className={FIELD} />
        </div>
        <fieldset>
          <legend className="text-base font-medium">Times a day</legend>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {Array.from({ length: MAX_PER_DAY }, (_, i) => i + 1).map((n) => (
              <label
                key={n}
                className={`flex h-12 cursor-pointer items-center justify-center rounded-lg text-lg font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 ${
                  perDay === n ? "bg-primary text-on-primary" : "border border-control hover:bg-canvas"
                }`}
              >
                <input type="radio" name={`${id}-per`} value={n} checked={perDay === n} onChange={() => setPerDay(n)} className="sr-only" />
                <span className="num">{n}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <button type="submit" className="h-14 w-full rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
          {medication ? "Save changes" : "Save medication"}
        </button>
        {medication && (
          <div className="flex gap-3">
            <button type="button" onClick={() => void toggle()} className="h-14 flex-1 rounded-lg border border-control text-base font-semibold hover:bg-canvas">
              {medication.active ? "Pause" : "Resume"}
            </button>
            <button type="button" onClick={() => void remove()} className="h-14 flex-1 rounded-lg border border-accent text-base font-semibold text-accent">
              Delete
            </button>
          </div>
        )}
      </form>
    </Sheet>
  );
}
