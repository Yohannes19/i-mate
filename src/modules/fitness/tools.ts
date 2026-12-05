import { addDays } from "@/core/dates";
import { formatKg } from "@/core/weight";
import { kg, readInt, readText, registerTool } from "../tools";
import { listPlanDays, weekProgress, weekStart } from "./plan";
import { exerciseNames, listWorkouts } from "./repo";
import { bestSet, formatSet, isNewRecord, progressFor, summarize } from "./stats";

registerTool({
  name: "get_workouts",
  description: "Recent workouts, newest first: date, name, number of exercises and sets, and total volume lifted in kilograms. Use for questions about how often or how much the person trained.",
  parameters: { type: "object", properties: { days_back: { type: "integer", description: "How many days back to look, 1 to 90. Default 14." } } },
  run: async (args, ctx) => {
    const days = readInt(args.days_back, "days_back", 1, 90, 14);
    const from = addDays(ctx.today, -(days - 1));
    const workouts = (await listWorkouts(ctx.db)).filter((w) => w.date >= from && w.date <= ctx.today);
    const sets = await ctx.db.sets.toArray();
    return {
      from,
      to: ctx.today,
      workout_count: workouts.length,
      workouts: workouts.slice(0, 30).map((w) => {
        const s = summarize(sets.filter((x) => x.workoutId === w.id));
        return { date: w.date, name: w.name || "Workout", exercises: s.exercises, sets: s.sets, volume_kg: kg(s.volumeGrams) };
      }),
    };
  },
});

registerTool({
  name: "get_exercise_progress",
  description:
    "Progress on ONE exercise: the best set ever, and the best estimated one-rep max of each recent workout, oldest first, plus whether the latest is a new record. Use for strength questions like 'how is my bench press going?'.",
  parameters: { type: "object", properties: { exercise: { type: "string", description: "The exercise name, for example Bench press." } }, required: ["exercise"] },
  run: async (args, ctx) => {
    const wanted = readText(args.exercise, "exercise");
    const known = await exerciseNames(ctx.db);
    const name = known.find((k) => k.toLowerCase() === wanted.toLowerCase());
    if (!name) return { found: false, note: `No sets logged for "${wanted}".`, exercises_logged: known.slice(0, 20) };
    const [workouts, sets] = await Promise.all([listWorkouts(ctx.db), ctx.db.sets.toArray()]);
    const points = progressFor(name, workouts, sets);
    const best = bestSet(sets.filter((s) => s.exercise.toLowerCase() === name.toLowerCase()));
    return {
      found: true,
      exercise: name,
      workouts_with_it: points.length,
      best_set: best ? { weight_kg: formatKg(best.weightGrams), reps: best.reps, text: formatSet(best) } : null,
      recent: points.slice(-8).map((p) => ({ date: p.date, estimated_one_rep_max_kg: kg(p.oneRepMaxGrams) })),
      latest_is_new_record: isNewRecord(points),
    };
  },
});

registerTool({
  name: "get_plan_progress",
  description:
    "The weekly training plan and this week's progress (weeks run Monday to Sunday): how many planned workouts are done, which days are done and when, which is next, and each day's exercises with sets x reps.",
  parameters: { type: "object", properties: {} },
  run: async (_args, ctx) => {
    const [days, workouts] = await Promise.all([listPlanDays(ctx.db), listWorkouts(ctx.db)]);
    if (days.length === 0) return { plan: false, note: "There is no weekly plan." };
    const p = weekProgress(days, workouts, ctx.today);
    return {
      plan: true,
      week_starts: weekStart(ctx.today),
      done: p.count,
      total: p.total,
      next_up: p.next?.name ?? null,
      days: days.map((d) => ({
        name: d.name,
        done_this_week: p.done.has(d.id),
        ...(p.done.has(d.id) ? { done_on: p.done.get(d.id) } : {}),
        exercises: d.exercises.map((e) => `${e.name} ${e.sets}x${e.reps}`),
      })),
    };
  },
});
