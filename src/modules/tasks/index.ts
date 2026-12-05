import { ListIcon } from "@/app/icons";
import { db } from "@/core/db";
import { registerLinkResolver } from "../links";
import type { AppModule } from "../types";
import { TasksSummary } from "./Summary";
import { TasksPage } from "./TasksPage";

registerLinkResolver("tasks", async (id) => {
  const task = await db.tasks.get(id);
  return task ? { label: task.title, to: "/tasks" } : null;
});

export const tasks: AppModule = {
  id: "tasks",
  name: "Tasks",
  path: "/tasks",
  Icon: ListIcon,
  Page: TasksPage,
  Summary: TasksSummary,
  quickAdd: { label: "Task", to: "/tasks?new=1" },
};
