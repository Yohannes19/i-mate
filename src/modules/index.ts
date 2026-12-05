import { body } from "./body";
import { brain } from "./brain";
import { expenses } from "./expenses";
import { fitness } from "./fitness";
import { focus } from "./focus";
import { habits } from "./habits";
import { journal } from "./journal";
import { notes } from "./notes";
import { tasks } from "./tasks";
import { reminders } from "./reminders";
import type { AppModule } from "./types";

/** Every feature of personalOS, in the order shown on the Home screen. Add a module
 * here and it appears there and gets its routes; give it `tab: true` for a tab bar
 * slot (only three fit). */
export const modules: AppModule[] = [brain, expenses, fitness, reminders, habits, journal, tasks, notes, focus, body];
