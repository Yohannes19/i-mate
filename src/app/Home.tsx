import { useState } from "react";
import { Link } from "react-router";
import { modules } from "@/modules";
import { PlusIcon } from "./icons";

function greeting(hour: number): string {
  if (hour < 5) return "Late one";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const QUICK = [
  { to: "/expenses?new=1", label: "Expense" },
  { to: "/fitness?new=1", label: "Workout" },
];

export function Home() {
  // Read the clock once, when the screen opens, not on every re-render.
  const [hour] = useState(() => new Date().getHours());
  return (
    <>
      <h1 className="scoreboard text-5xl sm:text-6xl">{greeting(hour)}</h1>
      <p className="mt-2 text-lg text-ink-soft">Your money and your training, on this device.</p>

      <ul className="mt-6 grid grid-cols-2 gap-3" aria-label="Quick add">
        {QUICK.map(({ to, label }) => (
          <li key={to}>
            <Link
              to={to}
              className="flex h-14 items-center justify-center gap-2 rounded-lg bg-primary text-lg font-semibold text-on-primary hover:bg-primary-hover"
            >
              <PlusIcon />
              {label}
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-8 space-y-4">
        {modules.map(({ id, HomeCard }) => (
          <HomeCard key={id} />
        ))}
      </div>
    </>
  );
}
