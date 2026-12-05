import { useLiveQuery } from "dexie-react-hooks";
import { getEmail } from "@/core/api";

/** Who is signed in on this device: `undefined` while loading, `null` when nobody. */
export function useAccountEmail(): string | null | undefined {
  return useLiveQuery(async () => (await getEmail()) ?? null, []);
}
