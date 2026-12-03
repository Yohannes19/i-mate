import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { listReminders } from "./repo";
import { deviceTimeZone, formatWhen, groupReminders } from "./times";

/** The line shown on the Home tile for Reminders. */
export function RemindersSummary() {
  const reminders = useLiveQuery(() => listReminders(), []);
  const [now] = useState(() => Date.now()); // read once, when the tile appears
  if (!reminders) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;

  const tz = deviceTimeZone();
  const groups = groupReminders(reminders, now, tz);
  const next = [...groups.today, ...groups.tomorrow, ...groups.later][0];

  return (
    <>
      {groups.earlier.length > 0 && (
        <p className="scoreboard mt-1 text-3xl text-accent">{groups.earlier.length} missed</p>
      )}
      {next ? (
        <p className="num mt-1 truncate text-base text-ink-soft">
          Next: {next.title}, {formatWhen(next.dueAt, now, tz)}
        </p>
      ) : (
        <p className="mt-1 text-base text-ink-soft">{groups.earlier.length > 0 ? "Nothing else coming up" : "Nothing coming up"}</p>
      )}
    </>
  );
}
