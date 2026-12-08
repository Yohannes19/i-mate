import type { ISODate } from "@/core/dates";
import { db as defaultDb, newId, type DoseLog, type Medication, type PersonalOSDB } from "@/core/db";

export const NAME_MAX = 40;
export const DOSE_MAX = 30;
export const MAX_PER_DAY = 4;

export interface MedicationInput {
  name: string;
  dose: string;
  perDay: number;
}

export function validateMedication(input: MedicationInput): MedicationInput {
  const name = input.name.trim().replace(/\s+/g, " ");
  const dose = input.dose.trim().replace(/\s+/g, " ");
  if (name === "") throw new Error("Give it a name, like Vitamin D.");
  if (name.length > NAME_MAX) throw new Error(`Keep the name under ${NAME_MAX} characters.`);
  if (dose.length > DOSE_MAX) throw new Error(`Keep the dose under ${DOSE_MAX} characters.`);
  if (!Number.isInteger(input.perDay) || input.perDay < 1 || input.perDay > MAX_PER_DAY) {
    throw new Error(`Choose how many times a day, 1 to ${MAX_PER_DAY}.`);
  }
  return { name, dose, perDay: input.perDay };
}

export async function addMedication(input: MedicationInput, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<Medication> {
  const med: Medication = { id: newId(), active: true, createdAt: now, ...validateMedication(input) };
  await d.medications.add(med);
  return med;
}

export async function updateMedication(id: string, input: MedicationInput, d: PersonalOSDB = defaultDb): Promise<void> {
  if ((await d.medications.update(id, validateMedication(input))) === 0) throw new Error("That medication no longer exists.");
}

export async function setActive(id: string, active: boolean, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.medications.update(id, { active });
}

/** Deleting also deletes its history. Returns both so Undo can bring them back. */
export async function deleteMedication(id: string, d: PersonalOSDB = defaultDb): Promise<{ med: Medication; logs: DoseLog[] } | undefined> {
  return d.transaction("rw", [d.medications, d.doseLogs], async () => {
    const med = await d.medications.get(id);
    if (!med) return undefined;
    const logs = await d.doseLogs.filter((l) => l.medicationId === id).toArray();
    await d.doseLogs.bulkDelete(logs.map((l) => l.id));
    await d.medications.delete(id);
    return { med, logs };
  });
}

export async function restoreMedication(removed: { med: Medication; logs: DoseLog[] }, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.transaction("rw", [d.medications, d.doseLogs], async () => {
    await d.medications.put(removed.med);
    await d.doseLogs.bulkPut(removed.logs);
  });
}

export const logId = (medicationId: string, date: ISODate) => `${medicationId}|${date}`;

/** Record one more dose today (up to the daily amount), or take one back (`delta` -1). Returns the new count. */
export async function recordDose(med: Medication, date: ISODate, delta: 1 | -1, d: PersonalOSDB = defaultDb): Promise<number> {
  return d.transaction("rw", d.doseLogs, async () => {
    const id = logId(med.id, date);
    const current = (await d.doseLogs.get(id))?.taken ?? 0;
    const next = Math.min(med.perDay, Math.max(0, current + delta));
    if (next === 0) await d.doseLogs.delete(id);
    else await d.doseLogs.put({ id, medicationId: med.id, date, taken: next });
    return next;
  });
}

export async function listMedications(d: PersonalOSDB = defaultDb): Promise<Medication[]> {
  return (await d.medications.toArray()).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}

export async function listDoseLogs(from: ISODate, d: PersonalOSDB = defaultDb): Promise<DoseLog[]> {
  return d.doseLogs.where("date").aboveOrEqual(from).toArray();
}
