import { useLiveQuery } from "dexie-react-hooks";
import { useToday } from "@/core/useToday";
import { formatKg } from "@/core/weight";
import { listWeights } from "./repo";
import { changeOver, formatChange } from "./stats";

export function BodySummary() {
  const entries = useLiveQuery(() => listWeights(), []);
  const today = useToday();
  if (!entries) return <p className="mt-1 text-base text-ink-soft">&nbsp;</p>;
  if (entries.length === 0) return <p className="mt-1 text-base text-ink-soft">No weight logged yet</p>;
  const change = changeOver(entries, today, 30);
  return (
    <>
      <p className="num mt-1 text-2xl font-medium">{formatKg(entries[0].grams)}</p>
      <p className="num mt-1 text-base text-ink-soft">{change === null ? "Log again for a trend" : `${formatChange(change)} in 30 days`}</p>
    </>
  );
}
