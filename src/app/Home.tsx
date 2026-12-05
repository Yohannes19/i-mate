import { useState } from "react";
import { Link } from "react-router";
import { modules } from "@/modules";

function greeting(hour: number): string {
  if (hour < 5) return "Late one";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The Home screen shows the modules and nothing else: one tile each, built from the
 * module list. Each module supplies its own short summary; Home draws the tile, so
 * every module looks the same here and a new one just appears. */
export function Home() {
  // Read the clock once, when the screen opens, not on every re-render.
  const [hour] = useState(() => new Date().getHours());

  return (
    <>
      <h1 className="scoreboard text-5xl sm:text-6xl">{greeting(hour)}</h1>

      <ul className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4" aria-label="Modules">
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
