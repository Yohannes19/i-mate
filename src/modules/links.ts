import type { EntityRef } from "@/core/db";

/** How modules point at each other's things.
 *
 * A reminder can say "this is about workout w1" without knowing how workouts are
 * stored: it keeps an EntityRef ({module, id}), and asks the owning module what
 * that is called and where to find it. Each module registers a resolver for its own
 * kind of thing when it loads. Nothing here imports any module, so modules never
 * depend on each other, only on this registry. */

export interface ResolvedLink {
  /** What to call it, e.g. "Push · Today". */
  label: string;
  /** Where in the app to see it. */
  to: string;
}

type Resolver = (id: string) => Promise<ResolvedLink | null>;

const resolvers = new Map<string, Resolver>();

export function registerLinkResolver(moduleId: string, resolver: Resolver): void {
  resolvers.set(moduleId, resolver);
}

/** What a link points at, or null if its module is unknown or the thing is gone
 * (deleted since the link was made): callers just don't show a broken link. */
export async function resolveLink(ref: EntityRef): Promise<ResolvedLink | null> {
  try {
    return (await resolvers.get(ref.module)?.(ref.id)) ?? null;
  } catch {
    return null;
  }
}
