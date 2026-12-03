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
  /** A summary tile for the home screen. */
  HomeCard: ComponentType;
  /** Further screens under this module, e.g. "/fitness/workout/:id". */
  routes?: ModuleRoute[];
}
