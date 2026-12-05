import type { ComponentType, SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement>;

export interface ModuleRoute {
  path: string;
  Element: ComponentType;
}

/** A feature of personalOS. To add one (habits, notes, sleep...): make a folder in
 * src/modules/, export one of these, and add it to the list in modules/index.ts.
 * The shell builds its navigation, routes and home cards from that list, so
 * nothing else needs to change. */
export interface AppModule {
  id: string;
  name: string;
  /** URL path, e.g. "/expenses". */
  path: string;
  Icon: ComponentType<IconProps>;
  /** The full screen. */
  Page: ComponentType;
  /** The short summary shown on this module's tile on the Home screen. Home draws
   * the tile (icon, name, link), so every module looks the same in the launcher. */
  Summary: ComponentType;
  /** Shown in the bottom tab bar (keep to three: it has room for few). Every module is
   * always on the Home screen, tab or not. */
  tab?: boolean;
  /** Further screens under this module, e.g. "/fitness/workout/:id". */
  routes?: ModuleRoute[];
}
