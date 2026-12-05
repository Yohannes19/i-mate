import type { ComponentType, SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement>;

export interface ModuleRoute {
  path: string;
  Element: ComponentType;
}

/** A feature of personalOS. To add one (habits, notes, sleep...): make a folder in
 * src/modules/, export one of these, and add it to the list in modules/index.ts.
 * The shell builds its navigation, routes and home grid from that list, so
 * nothing else needs to change. */
export interface AppModule {
  id: string;
  name: string;
  /** URL path, e.g. "/expenses". */
  path: string;
  Icon: ComponentType<IconProps>;
  /** Big artwork. A module with this is shown on Home as a large circle above the grid
   * (used by the Brain); every other module is a tile in the grid. */
  hero?: ComponentType<IconProps>;
  /** The full screen. */
  Page: ComponentType;
  /** Shown in the bottom tab bar (keep to three: it has room for few). Every module is
   * always on the Home screen, tab or not. */
  tab?: boolean;
  /** Further screens under this module, e.g. "/fitness/workout/:id". */
  routes?: ModuleRoute[];
}
