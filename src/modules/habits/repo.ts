import { db as defaultDb, newId, type Habit, type HabitCheck, type PersonalOSDB } from "@/core/db";
import { isISODate, type ISODate } from "@/core/dates";

export const NAME_MAX = 40;

export function validateName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Give the habit a name.");
  if (name.length > NAME_MAX) throw new Error(`Keep the name under ${NAME_MAX} characters.`);
  return name;
}

export async function addHabit(raw: string, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<Habit> {
  const name = validateName(raw);
  const clash = (await d.habits.toArray()).some((h) => h.name.toLowerCase() === name.toLowerCase());
  if (clash) throw new Error("You already track a habit with that name.");
  const habit: Habit = { id: newId(), name, createdAt: now };
  await d.habits.add(habit);
  return habit;
}

export async function renameHabit(id: string, raw: string, d: PersonalOSDB = defaultDb): Promise<void> {
  const name = validateName(raw);
  const others = (await d.habits.toArray()).filter((h) => h.id !== id);
  if (others.some((h) => h.name.toLowerCase() === name.toLowerCase())) {
    throw new Error("You already track a habit with that name.");
  }
  if (!(await d.habits.update(id, { name }))) throw new Error("That habit no longer exists.");
}

export const checkId = (habitId: string, date: ISODate) => `${habitId}:${date}`;

/** Mark a day done, or clear it if it already was. Future days can't be marked:
 * a streak you haven't earned yet would be a lie. Returns the new state. */
export async function toggleCheck(
  habitId: string,
  date: ISODate,
  today: ISODate,
  d: PersonalOSDB = defaultDb,
): Promise<boolean> {
  if (!isISODate(date)) throw new Error("That isn't a valid date.");
  if (date > today) throw new Error("You can't mark a day that hasn't happened yet.");
  if (!(await d.habits.get(habitId))) throw new Error("That habit no longer exists.");
  const id = checkId(habitId, date);
  if (await d.habitChecks.get(id)) {
    await d.habitChecks.delete(id);
    return false;
  }
  await d.habitChecks.add({ id, habitId, date });
  return true;
}

export interface HabitSnapshot {
  habit: Habit;
  checks: HabitCheck[];
}

/** Delete a habit and its history; returns both so the caller can offer Undo. */
export async function deleteHabit(id: string, d: PersonalOSDB = defaultDb): Promise<HabitSnapshot | undefined> {
  return d.transaction("rw", d.habits, d.habitChecks, async () => {
    const habit = await d.habits.get(id);
    if (!habit) return undefined;
    const checks = await d.habitChecks.where("habitId").equals(id).toArray();
    await d.habitChecks.where("habitId").equals(id).delete();
    await d.habits.delete(id);
    return { habit, checks };
  });
}

export async function restoreHabit(s: HabitSnapshot, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.transaction("rw", d.habits, d.habitChecks, async () => {
    await d.habits.put(s.habit);
    await d.habitChecks.bulkPut(s.checks);
  });
}

export async function listHabits(d: PersonalOSDB = defaultDb) {
  const [habits, checks] = await Promise.all([d.habits.toArray(), d.habitChecks.toArray()]);
  const byHabit = new Map<string, Set<ISODate>>();
  for (const h of habits) byHabit.set(h.id, new Set());
  for (const c of checks) byHabit.get(c.habitId)?.add(c.date);
  return habits
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((habit) => ({ habit, done: byHabit.get(habit.id) ?? new Set<ISODate>() }));
}
