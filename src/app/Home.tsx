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

/** The Home screen is a launcher: one tile per module, built from the module list.
 * Each module supplies its own short summary; Home draws the tile, so every module
 * looks the same here and a new one just appears. */
export function Home() {
  // Read the clock once, when the screen opens, not on every re-render.
  const [hour] = useState(() => new Date().getHours());
  const quick = modules.flatMap((m) => (m.quickAdd ? [m.quickAdd] : []));

  return (
    <>
      <h1 className="scoreboard text-5xl sm:text-6xl">{greeting(hour)}</h1>
      <p className="mt-2 text-lg text-ink-soft">Your day, on this device.</p>

      {quick.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-3" aria-label="Quick add">
          {quick.map(({ to, label }) => (
            <li key={to} className="min-w-[8.5rem] flex-1">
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
      )}

      <ul className="mt-8 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4" aria-label="Modules">
        {modules.map(({ id, name, path, Icon, Summary }) => (
          <li key={id}>
            <Link
              to={path}
              className="flex h-full min-h-36 flex-col rounded-2xl border border-rule bg-surface p-5 hover:bg-canvas"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-canvas">
                  <Icon />
                </span>
                <span className="scoreboard text-3xl">{name}</span>
              </span>
              <span className="mt-3 block min-w-0">
                <Summary />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
