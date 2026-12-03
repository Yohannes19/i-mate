import type { Category } from "@/core/db";

export const CATEGORY_LABEL: Record<Category, string> = {
  food: "Food",
  transport: "Transport",
  home: "Home",
  fun: "Fun",
  health: "Health",
  shopping: "Shopping",
  bills: "Bills",
  other: "Other",
};

/** Full class names (Tailwind only generates classes it can see written out).
 * Colour is never the only signal: every chip also carries the category's name. */
export const CATEGORY_STYLE: Record<Category, string> = {
  food: "bg-cat-food text-cat-food-ink",
  transport: "bg-cat-transport text-cat-transport-ink",
  home: "bg-cat-home text-cat-home-ink",
  fun: "bg-cat-fun text-cat-fun-ink",
  health: "bg-cat-health text-cat-health-ink border border-control",
  shopping: "bg-cat-shopping text-cat-shopping-ink",
  bills: "bg-cat-bills text-cat-bills-ink",
  other: "bg-cat-other text-cat-other-ink",
};
