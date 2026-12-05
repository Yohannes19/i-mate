import { db as defaultDb, newId, type PersonalOSDB, type Task, type TaskPriority } from "@/core/db";
import { addDays, isISODate, type ISODate } from "@/core/dates";

export const TITLE_MAX = 120;

export interface TaskInput {
  title: string;
  dueDate: ISODate | null;
  priority: TaskPriority;
}

export function validateTask(input: TaskInput): TaskInput {
  const title = input.title.trim().replace(/\s+/g, " ");
  if (!title) throw new Error("Give the task a title.");
  if (title.length > TITLE_MAX) throw new Error(`Keep the title under ${TITLE_MAX} characters.`);
  if (input.dueDate !== null && !isISODate(input.dueDate)) throw new Error("Choose a valid due date.");
  if (input.priority !== "normal" && input.priority !== "high") throw new Error("Choose a priority.");
  return { title, dueDate: input.dueDate, priority: input.priority };
}

export async function addTask(input: TaskInput, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<Task> {
  const clean = validateTask(input);
  const task: Task = { id: newId(), ...clean, done: false, doneAt: null, createdAt: now };
  await d.tasks.add(task);
  return task;
}

export async function updateTask(id: string, input: TaskInput, d: PersonalOSDB = defaultDb): Promise<void> {
  const clean = validateTask(input);
  if (!(await d.tasks.update(id, clean))) throw new Error("That task no longer exists.");
}

export async function setDone(id: string, done: boolean, now = Date.now(), d: PersonalOSDB = defaultDb): Promise<void> {
  await d.tasks.update(id, { done, doneAt: done ? now : null });
}

export async function deleteTask(id: string, d: PersonalOSDB = defaultDb): Promise<Task | undefined> {
  const existing = await d.tasks.get(id);
  if (existing) await d.tasks.delete(id);
  return existing;
}

export async function restoreTask(task: Task, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.tasks.put(task);
}

export async function clearDone(d: PersonalOSDB = defaultDb): Promise<Task[]> {
  const done = await d.tasks.filter((t) => t.done).toArray();
  await d.tasks.bulkDelete(done.map((t) => t.id));
  return done;
}

export async function restoreMany(tasks: Task[], d: PersonalOSDB = defaultDb): Promise<void> {
  await d.tasks.bulkPut(tasks);
}

export const listTasks = (d: PersonalOSDB = defaultDb) => d.tasks.toArray();

export interface TaskGroups {
  overdue: Task[];
  today: Task[];
  upcoming: Task[];
  someday: Task[];
  done: Task[];
}

/** Open tasks sort by priority (high first), then due date, then age. */
function byUrgency(a: Task, b: Task): number {
  if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
  const ad = a.dueDate ?? "9999";
  const bd = b.dueDate ?? "9999";
  if (ad !== bd) return ad < bd ? -1 : 1;
  return a.createdAt - b.createdAt;
}

export function groupTasks(tasks: readonly Task[], today: ISODate): TaskGroups {
  const g: TaskGroups = { overdue: [], today: [], upcoming: [], someday: [], done: [] };
  for (const t of [...tasks].sort(byUrgency)) {
    if (t.done) g.done.push(t);
    else if (t.dueDate === null) g.someday.push(t);
    else if (t.dueDate < today) g.overdue.push(t);
    else if (t.dueDate === today) g.today.push(t);
    else g.upcoming.push(t);
  }
  g.done.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)); // finished most recently first
  return g;
}

/** "Today", "Tomorrow", "Fri 4 Dec" for due dates; overdue ones say how late. */
export function dueLabel(due: ISODate, today: ISODate): string {
  if (due === today) return "Due today";
  if (due === addDays(today, 1)) return "Due tomorrow";
  if (due < today) {
    const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86_400_000);
    return days === 1 ? "1 day late" : `${days} days late`;
  }
  return `Due ${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" }).format(
    new Date(`${due}T12:00:00`),
  )}`;
}
