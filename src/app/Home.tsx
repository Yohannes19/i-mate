import { useState } from "react";
import { Link } from "react-router";
import { modules } from "@/modules";

function greeting(hour: number): string {
  if (hour < 5) return "Late one";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The Home screen: the Brain as a big circle, then every other module as a tile in
 * a grid. Tiles show only an icon and a name: what a module knows is shown inside it.
 * The grid has at least two columns at every screen size (a phone gets two, never a
 * single column), and is built from the module list, so a new module just appears. */
export function Home() {
  // Read the clock once, when the screen opens, not on every re-render.
  const [hour] = useState(() => new Date().getHours());
  const heroes = modules.filter((m) => m.hero);
  const tiles = modules.filter((m) => !m.hero);

  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col justify-center lg:min-h-0">
      {/* One centred column: greeting, then the Brain, then the grid, on a steady 24 px rhythm. */}
      <h1 className="scoreboard text-center text-4xl sm:text-5xl">{greeting(hour)}</h1>

      {heroes.map(({ id, name, path, hero: Art }) => (
        <div key={id} className="mt-6 flex justify-center">
          <Link to={path} className="group flex flex-col items-center gap-2 rounded-full">
            <span className="flex h-40 w-40 items-center justify-center rounded-full border-2 border-ink bg-surface text-ink group-hover:bg-canvas sm:h-48 sm:w-48">
              {Art && <Art className="h-24 w-24 sm:h-28 sm:w-28" />}
            </span>
            <span className="scoreboard text-3xl">{name}</span>
          </Link>
        </div>
      ))}

      <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4" aria-label="Modules">
        {tiles.map(({ id, name, path, Icon }) => (
          <li key={id} className="min-w-0">
            <Link
              to={path}
              className="flex aspect-[5/4] flex-col items-center justify-center gap-2 rounded-2xl border border-rule bg-surface p-2 text-center hover:bg-canvas"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-canvas">
                <Icon />
              </span>
              <span className="scoreboard max-w-full text-xl [overflow-wrap:anywhere] min-[360px]:text-2xl">{name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
