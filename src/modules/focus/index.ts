import { TimerIcon } from "@/app/icons";
import { registerInsight } from "../insights";
import type { AppModule } from "../types";
import { FocusPage } from "./FocusPage";
import { getActive, listSessions } from "./repo";
import { formatMinutes, minutesInLast, minutesOn } from "./stats";
import { FocusSummary } from "./Summary";

registerInsight({
  id: "focus",
  name: "Focus",
  keywords: ["focus", "focused", "pomodoro", "deep", "concentrate", "timer", "session", "sessions"],
  facts: async (today) => {
    const sessions = await listSessions();
    const facts = [
      `Focused ${formatMinutes(minutesOn(sessions, today))} today and ${formatMinutes(minutesInLast(sessions, today, 7))} in the last 7 days.`,
    ];
    if (await getActive()) facts.push("A focus session is running right now.");
    return facts;
  },
});

export const focus: AppModule = {
  id: "focus",
  name: "Focus",
  path: "/focus",
  Icon: TimerIcon,
  Page: FocusPage,
  Summary: FocusSummary,
};
