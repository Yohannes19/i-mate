import { useState } from "react";
import { useNavigate } from "react-router";
import { Sheet } from "@/app/Sheet";
import { todayISO } from "@/core/dates";
import { NAME_MAX, startWorkout } from "./repo";

/** Start a workout: an optional name (people reuse "Push", "Pull", "Legs") and go. */
export function StartSheet({ recentNames, onClose }: { recentNames: string[]; onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    try {
      const workout = await startWorkout(name, todayISO());
      navigate(`/fitness/workout/${workout.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Sheet title="Start workout" onClose={onClose}>
      <form onSubmit={start} className="space-y-5 px-5 py-5">
        <p className="text-base text-ink-soft">For a workout that isn&rsquo;t in your plan. To follow the plan, press Start on a day.</p>
        <div>
          <label htmlFor="workout-name" className="text-base font-medium">
            Name <span className="font-normal text-ink-soft">(optional)</span>
          </label>
          <input
            id="workout-name"
            autoFocus
            autoComplete="off"
            maxLength={NAME_MAX}
            placeholder="Push, Pull, Legs..."
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-lg"
          />
          {recentNames.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Recent workout names">
              {recentNames.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setName(n)}
                  className="h-12 rounded-full border border-control px-4 text-base hover:bg-canvas"
                >
                  {n}
                </button>
              ))}
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}
        <button type="submit" className="h-14 w-full rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
          Start
        </button>
      </form>
    </Sheet>
  );
}
