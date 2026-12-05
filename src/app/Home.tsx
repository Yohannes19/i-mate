import { useState } from "react";
import { Link } from "react-router";
import { modules } from "@/modules";

function greeting(hour: number): string {
  if (hour < 5) return "Late one";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The Home screen is a grid of the modules, each showing only its icon and name.
 * No figures: what a module knows is shown inside it, once you open it. The grid is
 * built from the module list, so a new module just appears here. */
export function Home() {
  // Read the clock once, when the screen opens, not on every re-render.
  const [hour] = useState(() => new Date().getHours());

  return (
    <>
      <h1 className="scoreboard text-5xl sm:text-6xl">{greeting(hour)}</h1>

      <ul className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4" aria-label="Modules">
        {modules.map(({ id, name, path, Icon }) => (
          <li key={id}>
            <Link
              to={path}
              className="flex h-full min-h-24 items-center gap-3 rounded-2xl border border-rule bg-surface p-5 hover:bg-canvas"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-canvas">
                <Icon />
              </span>
              <span className="scoreboard text-3xl">{name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
