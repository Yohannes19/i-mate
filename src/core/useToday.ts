import { useEffect, useState } from "react";
import { todayISO, type ISODate } from "./dates";

/** Today's date, kept current: a screen left open past midnight moves on to the
 * new day by itself, and a phone woken from sleep catches up at once. */
export function useToday(): ISODate {
  const [today, setToday] = useState(() => todayISO());
  useEffect(() => {
    const update = () => setToday(todayISO());
    const timer = setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return today;
}
