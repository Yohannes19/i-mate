import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useToast } from "@/app/Toast";
import { ReminderSheet } from "@/modules/reminders/ReminderSheet";
import { quickTimes, deviceTimeZone } from "@/modules/reminders/times";
import { formatDay } from "@/core/dates";
import { db } from "@/core/db";
import { formatKg, parseKgToGrams } from "@/core/weight";
import {
  addSet,
  canonicalExercise,
  deleteSet,
  deleteWorkout,
  exerciseNames,
  lastSession,
  restoreSet,
  restoreWorkout,
  setsOfWorkout,
} from "./repo";
import { plannedProgress } from "./plan";
import { formatClock, formatSet, formatVolume, groupSetsByExercise, summarize } from "./stats";

const FIELD = "mt-1.5 block h-14 w-full rounded-lg border border-control bg-surface px-4 text-xl";
const STEP =
  "h-14 w-14 shrink-0 rounded-lg border border-control text-2xl font-semibold hover:bg-canvas";
const REST_WINDOW_MS = 30 * 60 * 1000;

/** The current time, refreshed every second (for the rest timer). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function WorkoutPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  // `undefined` while loading, `null` when there is no such workout.
  const workout = useLiveQuery(async () => (await db.workouts.get(id)) ?? null, [id]);
  const sets = useLiveQuery(() => setsOfWorkout(id), [id]);
  const names = useLiveQuery(() => exerciseNames(), []);
  // The plan day this workout was started from, if any (null when there is none or it was deleted).
  const planDayId = workout?.planDayId ?? null;
  const planDay = useLiveQuery(async () => (planDayId ? ((await db.planDays.get(planDayId)) ?? null) : null), [planDayId]);

  const [typed, setTyped] = useState<string | null>(null); // null: follow the last exercise
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  // When set, the reminder sheet is open, suggesting this time (tomorrow morning).
  const [remindAt, setRemindAt] = useState<number | null>(null);

  const lastSet = sets?.[sets.length - 1];
  const exercise = typed ?? lastSet?.exercise ?? "";
  const canonical = canonicalExercise(exercise, names ?? []);
  const previous = useLiveQuery(
    () => (canonical ? lastSession(canonical, id) : Promise.resolve(null)),
    [canonical, id],
  );

  const lastInThisWorkout = [...(sets ?? [])]
    .reverse()
    .find((s) => s.exercise.toLowerCase() === canonical.toLowerCase());
  const suggested = lastInThisWorkout ?? previous?.sets[previous.sets.length - 1];

  if (workout === undefined) return <p className="text-ink-soft">Loading&hellip;</p>;
  if (workout === null) {
    return (
      <>
        <h1 className="scoreboard text-5xl">Not found</h1>
        <p className="mt-3 text-lg text-ink-soft">That workout doesn&rsquo;t exist any more.</p>
        <Link to="/fitness" className="mt-6 inline-flex h-12 items-center rounded-lg border border-control px-5 text-base font-semibold">
          Back to Fitness
        </Link>
      </>
    );
  }

  function bumpWeight(deltaGrams: number) {
    const current = parseKgToGrams(weight) ?? suggested?.weightGrams ?? 0;
    setWeight(formatKg(Math.max(0, current + deltaGrams)));
  }
  function bumpReps(delta: number) {
    const current = /^\d+$/.test(reps) ? Number(reps) : (suggested?.reps ?? 0);
    setReps(String(Math.min(1000, Math.max(1, current + delta))));
  }

  async function log(weightGrams: number, repCount: number) {
    try {
      const saved = await addSet({ workoutId: id, exercise, reps: repCount, weightGrams });
      setError(null);
      setAnnounce(`Added ${saved.exercise}: ${formatSet(saved)}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const grams = parseKgToGrams(weight);
    if (grams === null) return setError("Enter the weight in kg (0 for bodyweight).");
    if (!/^\d+$/.test(reps)) return setError("Enter the number of reps.");
    await log(grams, Number(reps));
  }

  async function removeSet(setId: string, label: string) {
    const removed = await deleteSet(setId);
    if (removed) {
      toast({ message: `Removed ${label}`, actionLabel: "Undo", onAction: () => restoreSet(removed) });
    }
  }

  async function removeWorkout() {
    const snapshot = await deleteWorkout(id);
    navigate("/fitness", { replace: true });
    if (snapshot) {
      toast({
        message: `Deleted ${workout?.name || "workout"} (${snapshot.sets.length} sets)`,
        actionLabel: "Undo",
        onAction: async () => {
          await restoreWorkout(snapshot);
          navigate(`/fitness/workout/${snapshot.workout.id}`);
        },
      });
    }
  }

  const groups = groupSetsByExercise(sets ?? []);
  const summary = summarize(sets ?? []);

  return (
    <>
      <Link to="/fitness" className="inline-flex h-12 items-center text-base text-ink-soft underline underline-offset-4">
        &larr; Fitness
      </Link>
      <h1 className="scoreboard text-5xl">{workout.name || "Workout"}</h1>
      <p className="mt-1 text-lg text-ink-soft">{formatDay(workout.date)}</p>

      <dl className="num mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          ["Sets", String(summary.sets)],
          ["Exercises", String(summary.exercises)],
          ["Volume", formatVolume(summary.volumeGrams)],
        ].map(([term, value]) => (
          <div key={term} className="rounded-lg border border-rule bg-surface py-2">
            <dt className="text-sm text-ink-soft">{term}</dt>
            <dd className="scoreboard text-2xl">{value}</dd>
          </div>
        ))}
      </dl>

      <RestTimer since={lastSet?.createdAt} />

      {planDay && (
        <section aria-label="Workout plan" className="mt-5 rounded-xl border border-rule bg-surface p-4">
          <h2 className="scoreboard text-3xl">The plan</h2>
          <p className="text-base text-ink-soft">Tap an exercise to fill in the form below.</p>
          <ul className="mt-2 space-y-2">
            {plannedProgress(planDay, sets ?? []).map(({ exercise: e, logged, complete }) => (
              <li key={e.name}>
                <button
                  type="button"
                  aria-pressed={canonical.toLowerCase() === e.name.toLowerCase()}
                  onClick={() => {
                    setTyped(e.name);
                    setReps(String(e.reps));
                  }}
                  className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border px-4 text-left text-lg ${
                    canonical.toLowerCase() === e.name.toLowerCase() ? "border-ink bg-canvas" : "border-rule hover:bg-canvas"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {complete && <span aria-hidden="true">&#10003; </span>}
                      {e.name}
                    </span>
                    <span className="num block text-base text-ink-soft">
                      {e.sets}&times;{e.reps} planned
                    </span>
                  </span>
                  <span className="num shrink-0 text-base">
                    {complete ? "Done" : `${logged} of ${e.sets}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form onSubmit={submit} className="mt-5 space-y-4 rounded-xl border border-rule bg-surface p-4" noValidate>
        <h2 className="scoreboard text-3xl">Add a set</h2>

        <div>
          <label htmlFor="exercise" className="text-base font-medium">
            Exercise
          </label>
          <input
            id="exercise"
            list="exercise-names"
            autoComplete="off"
            value={exercise}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Bench press"
            className={FIELD}
          />
          <datalist id="exercise-names">
            {(names ?? []).map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>

        {previous && (
          <p className="rounded-lg bg-canvas px-3 py-2 text-base">
            <span className="text-ink-soft">Last time ({formatDay(previous.workout.date)}): </span>
            <span className="num font-medium">{previous.sets.map(formatSet).join(", ")}</span>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="weight" className="text-base font-medium">
              Weight (kg)
            </label>
            <input
              id="weight"
              inputMode="decimal"
              autoComplete="off"
              value={weight}
              placeholder={suggested ? formatKg(suggested.weightGrams) : "60"}
              onChange={(e) => setWeight(e.target.value)}
              className={`${FIELD} num`}
            />
            <div className="mt-2 flex gap-2">
              <button type="button" aria-label="2.5 kg less" onClick={() => bumpWeight(-2500)} className={STEP}>
                &minus;
              </button>
              <button type="button" aria-label="2.5 kg more" onClick={() => bumpWeight(2500)} className={STEP}>
                +
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="reps" className="text-base font-medium">
              Reps
            </label>
            <input
              id="reps"
              inputMode="numeric"
              autoComplete="off"
              value={reps}
              placeholder={suggested ? String(suggested.reps) : "8"}
              onChange={(e) => setReps(e.target.value)}
              className={`${FIELD} num`}
            />
            <div className="mt-2 flex gap-2">
              <button type="button" aria-label="One rep less" onClick={() => bumpReps(-1)} className={STEP}>
                &minus;
              </button>
              <button type="button" aria-label="One rep more" onClick={() => bumpReps(1)} className={STEP}>
                +
              </button>
            </div>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-accent px-4 py-3 text-base text-accent">
            {error}
          </p>
        )}

        <button type="submit" className="h-14 w-full rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover">
          Add set
        </button>
        {lastInThisWorkout && (
          <button
            type="button"
            onClick={() => void log(lastInThisWorkout.weightGrams, lastInThisWorkout.reps)}
            className="h-14 w-full rounded-lg border border-control text-base font-semibold hover:bg-canvas"
          >
            Repeat {formatSet(lastInThisWorkout)}
          </button>
        )}
      </form>

      <p role="status" className="sr-only">
        {announce}
      </p>

      <section aria-label="Sets" className="mt-6 space-y-4">
        {groups.length === 0 && (
          <p className="rounded-xl border border-dashed border-control px-5 py-8 text-center text-base text-ink-soft">
            No sets yet. Add your first above.
          </p>
        )}
        {groups.map((group) => (
          <div key={group.exercise} className="rounded-xl border border-rule bg-surface p-4">
            <h2 className="scoreboard text-2xl">{group.exercise}</h2>
            <ol className="mt-2">
              {group.sets.map((set, index) => (
                <li key={set.id} className="flex items-center justify-between gap-3 border-t border-rule first:border-t-0">
                  <span className="num flex-1 py-2 text-lg">
                    <span className="mr-3 text-ink-soft">{index + 1}</span>
                    {formatSet(set)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete set ${index + 1} of ${group.exercise}, ${formatSet(set)}`}
                    onClick={() => void removeSet(set.id, `${group.exercise} ${formatSet(set)}`)}
                    className="h-12 w-12 rounded-lg text-xl text-ink-soft hover:bg-canvas"
                  >
                    &times;
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </section>

      <button
        type="button"
        onClick={() => setRemindAt(quickTimes(Date.now(), deviceTimeZone())[2].at)}
        className="mt-8 h-12 rounded-lg border border-control px-5 text-base font-semibold hover:bg-canvas"
      >
        Remind me to train again
      </button>
      {remindAt !== null && (
        <ReminderSheet
          prefill={{ title: "Train again", dueAt: remindAt, link: { module: "fitness", id } }}
          onClose={() => setRemindAt(null)}
        />
      )}

      <button
        type="button"
        onClick={() => void removeWorkout()}
        className="mt-3 ml-3 h-12 rounded-lg border border-accent px-5 text-base font-semibold text-accent"
      >
        Delete workout
      </button>
    </>
  );
}

/** Counts up from your last set, so you know how long you have rested. Shown only
 * while a workout is live (a set in the last half hour). */
function RestTimer({ since }: { since: number | undefined }) {
  const now = useNow();
  if (since === undefined || now - since > REST_WINDOW_MS) return null;
  return (
    <p className="mt-4 flex items-baseline justify-between rounded-lg border border-rule bg-surface px-4 py-2">
      <span className="text-base text-ink-soft">Rest</span>
      {/* role="timer": announced only when asked, not every second. */}
      <span role="timer" className="scoreboard text-4xl">
        {formatClock((now - since) / 1000)}
      </span>
    </p>
  );
}
