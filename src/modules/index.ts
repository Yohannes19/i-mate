import { brain } from "./brain";
import { expenses } from "./expenses";
import { fitness } from "./fitness";
import { journal } from "./journal";
import { reminders } from "./reminders";
import { medication } from "./medication";
import { subscriptions } from "./subscriptions";
import type { AppModule } from "./types";

/** Every feature of personalOS, in the order shown on the Home screen. Add a module
 * here and it appears there and gets its routes; give it `tab: true` for a tab bar
 * slot (only three fit). */
export const modules: AppModule[] = [brain, expenses, subscriptions, fitness, medication, reminders, journal];
