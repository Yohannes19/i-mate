import { formatDay } from "@/core/dates";
import { formatEstimateKg } from "@/core/weight";
import type { ProgressPoint } from "./stats";

const W = 320;
const H = 140;
const PAD = { left: 8, right: 8, top: 14, bottom: 18 };

/** Estimated one-rep max per workout, as a line. The picture is a summary: the
 * same numbers are in the table underneath, and the label says what the line did. */
export function ProgressChart({ exercise, points }: { exercise: string; points: ProgressPoint[] }) {
  if (points.length < 2) {
    return (
      <p className="rounded-lg border border-dashed border-control px-4 py-6 text-center text-base text-ink-soft">
        {points.length === 0
          ? `No sets with weight logged for ${exercise} yet.`
          : "Log this exercise in another workout to see a trend."}
      </p>
    );
  }

  const values = points.map((p) => p.oneRepMaxGrams);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => PAD.left + (i * (W - PAD.left - PAD.right)) / (points.length - 1);
  const y = (v: number) => PAD.top + (1 - (v - min) / span) * (H - PAD.top - PAD.bottom);

  const first = points[0];
  const last = points[points.length - 1];
  const change = last.oneRepMaxGrams - first.oneRepMaxGrams;
  const label =
    `${exercise}: estimated one-rep max ${change === 0 ? "stayed at" : change > 0 ? "rose from" : "fell from"} ` +
    `${formatEstimateKg(first.oneRepMaxGrams)} kg ${change === 0 ? "" : `to ${formatEstimateKg(last.oneRepMaxGrams)} kg `}` +
    `across ${points.length} workouts.`;

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="h-auto w-full overflow-visible"
      >
        <polyline
          points={points.map((p, i) => `${x(i)},${y(p.oneRepMaxGrams)}`).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {points.map((p, i) => (
          <circle
            key={p.workoutId}
            cx={x(i)}
            cy={y(p.oneRepMaxGrams)}
            r={i === points.length - 1 ? 5 : 3.5}
            className={i === points.length - 1 ? "fill-accent" : "fill-ink"}
          />
        ))}
        <text x={PAD.left} y={H - 3} className="fill-ink-soft" fontSize="11">
          {formatDay(first.date)}
        </text>
        <text x={W - PAD.right} y={H - 3} textAnchor="end" className="fill-ink-soft" fontSize="11">
          {formatDay(last.date)}
        </text>
        <text x={PAD.left} y={10} className="fill-ink-soft" fontSize="11">
          {formatEstimateKg(max)} kg
        </text>
      </svg>
      <details className="mt-2 text-base">
        <summary className="flex min-h-12 cursor-pointer items-center text-ink-soft">Show the numbers</summary>
        <table className="num w-full text-left text-base">
          <caption className="sr-only">Estimated one-rep max for {exercise}</caption>
          <thead>
            <tr>
              <th scope="col" className="py-1 pr-4 font-medium">Date</th>
              <th scope="col" className="py-1 font-medium">Est. 1RM</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.workoutId} className="border-t border-rule">
                <td className="py-1.5 pr-4">{formatDay(p.date)}</td>
                <td className="py-1.5">{formatEstimateKg(p.oneRepMaxGrams)} kg</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
