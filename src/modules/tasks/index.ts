import { ListIcon } from "@/app/icons";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { TasksSummary } from "./Summary";
import { TasksPage } from "./TasksPage";
import { registerInsight } from "../insights";
import { groupTasks, listTasks } from "./repo";

registerLinkResolver("tasks", async (id) => {
  const task = await db.tasks.get(id);
  return task ? { label: task.title, to: "/tasks" } : null;
});

registerInsight({
  id: "tasks",
  name: "Tasks",
  keywords: ["task", "tasks", "todo", "to-do", "overdue", "done", "finish", "finished", "deadline"],
  facts: async (today) => {
    const g = groupTasks(await listTasks(), today);
    const open = g.overdue.length + g.today.length + g.upcoming.length + g.someday.length;
    const facts = [`${open} open tasks: ${g.overdue.length} overdue, ${g.today.length} due today.`];
    if (g.done.length > 0) facts.push(`${g.done.length} tasks are marked done.`);
    return facts;
  },
});

export const tasks: AppModule = {
  id: "tasks",
  name: "Tasks",
  path: "/tasks",
  Icon: ListIcon,
  Page: TasksPage,
  Summary: TasksSummary,
};
