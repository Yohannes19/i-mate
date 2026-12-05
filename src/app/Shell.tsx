import { NavLink, Outlet } from "react-router";
import { FocusWatcher } from "./FocusWatcher";
import { ToastProvider } from "./Toast";
import { useOnline } from "@/core/device";
import { modules } from "@/modules";
import { HomeIcon, SettingsIcon } from "./icons";

/** The tab bar has room for Home, Settings and three modules (the ones marked `tab`).
 * Every module is reached from the Home screen, which lists them all. */
const NAV = [
  { to: "/", label: "Home", Icon: HomeIcon, end: true },
  ...modules.filter((m) => m.tab).map((m) => ({ to: m.path, label: m.name, Icon: m.Icon, end: false })),
  { to: "/settings", label: "Settings", Icon: SettingsIcon, end: false },
];

export function Shell() {
  const online = useOnline();

  return (
    <ToastProvider>
    <FocusWatcher />
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-3"
      >
        Skip to content
      </a>

      {/* Wide screens: a rail on the left. */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-8 border-r border-rule bg-surface p-5 lg:flex">
        <p className="scoreboard px-3 pt-2 text-3xl">
          personal<span className="text-accent">OS</span>
        </p>
        <nav aria-label="Main">
          <ul className="flex flex-col gap-1">
            {NAV.map(({ to, label, Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `flex h-12 items-center gap-3 rounded-lg px-3 text-lg font-medium ${
                      isActive ? "bg-canvas font-semibold" : "hover:bg-canvas"
                    }`
                  }
                >
                  <Icon />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <main
        id="main"
        className="mx-auto w-full max-w-2xl px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] lg:pb-12"
      >
        {!online && (
          <p
            role="status"
            className="mb-4 rounded-lg border border-control px-4 py-2 text-base"
          >
            You&rsquo;re offline. Everything still works, and it&rsquo;s all saved on this
            device.
          </p>
        )}
        <Outlet />
      </main>

      {/* Phones: a tab bar in thumb reach, above the home indicator. */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
          {NAV.map(({ to, label, Icon, end }) => (
            <li key={to} className="flex">
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  `relative flex min-h-16 w-full flex-col items-center justify-center gap-1 text-sm ${
                    isActive
                      ? "font-semibold text-ink before:absolute before:inset-x-5 before:top-0 before:h-1 before:rounded-b before:bg-accent"
                      : "text-ink-soft"
                  }`
                }
              >
                <Icon />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
    </ToastProvider>
  );
}
