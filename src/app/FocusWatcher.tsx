import { useEffect } from "react";
import { finishIfDue } from "@/modules/focus/repo";
import { formatMinutes } from "@/modules/focus/stats";
import { useToast } from "./Toast";

/** Notices when a focus session's time is up, wherever in the app you are: it records
 * the session and tells you once. Checks when the app opens, when it comes back to
 * the screen, and every few seconds. (Focus has its own faster check while its
 * screen is open; if both run at once, only the first one records anything.) */
export function FocusWatcher() {
  const toast = useToast();
  useEffect(() => {
    const check = () =>
      void finishIfDue().then((s) => s && toast({ message: `Focus session complete: ${formatMinutes(s.minutes)}` }));
    check();
    const timer = setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [toast]);
  return null;
}
