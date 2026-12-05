import { useLiveQuery } from "dexie-react-hooks";
import { useToday } from "@/core/useToday";
import { getActive, listSessions } from "./repo";
import { formatMinutes, minutesInLast, minutesOn } from "./stats";

export function FocusSummary() {
  const sessions = useLiveQuery(() => listSessions(), []);
  const active = useLiveQuery(() => getActive());
  const today = useToday();
  if (!sessions) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;
  return (
    <>
      <p className="scoreboard mt-1 text-3xl">{active ? "Running now" : `${formatMinutes(minutesOn(sessions, today))} today`}</p>
      <p className="num mt-1 text-base text-ink-soft">{formatMinutes(minutesInLast(sessions, today, 7))} this week</p>
    </>
  );
}
