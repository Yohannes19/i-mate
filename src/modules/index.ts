import { expenses } from "./expenses";
import { fitness } from "./fitness";
import { habits } from "./habits";
import { journal } from "./journal";
import { tasks } from "./tasks";
import { reminders } from "./reminders";
import type { AppModule } from "./types";

/** Every feature of personalOS, in the order shown in the navigation.
 * Add a new module here and it appears in the tab bar, the routes and the home
 * screen. Keep it to about three: the tab bar has room for few. */
export const modules: AppModule[] = [expenses, fitness, reminders, habits, journal, tasks];
