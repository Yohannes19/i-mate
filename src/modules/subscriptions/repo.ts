import { isISODate } from "@/core/dates";
import { db as defaultDb, newId, type BillingPeriod, type PersonalOSDB, type Subscription } from "@/core/db";

export const NAME_MAX = 40;
export const PERIODS: readonly { value: BillingPeriod; label: string; per: string }[] = [
  { value: "weekly", label: "Weekly", per: "week" },
  { value: "monthly", label: "Monthly", per: "month" },
  { value: "yearly", label: "Yearly", per: "year" },
];
export const periodWord = (p: BillingPeriod) => PERIODS.find((x) => x.value === p)?.per ?? "";

export interface SubscriptionInput {
  name: string;
  amountCents: number;
  period: BillingPeriod;
  anchorDate: string;
}

export function validateSubscription(input: SubscriptionInput): SubscriptionInput {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name === "") throw new Error("Give it a name, like Netflix.");
  if (name.length > NAME_MAX) throw new Error(`Keep the name under ${NAME_MAX} characters.`);
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 1) throw new Error("Enter an amount greater than zero.");
  if (!PERIODS.some((p) => p.value === input.period)) throw new Error("Choose how often it charges.");
  if (!isISODate(input.anchorDate)) throw new Error("Choose a valid date.");
  return { ...input, name };
}

export async function addSubscription(input: SubscriptionInput, d: PersonalOSDB = defaultDb): Promise<Subscription> {
  const sub: Subscription = { id: newId(), active: true, createdAt: Date.now(), ...validateSubscription(input) };
  await d.subscriptions.add(sub);
  return sub;
}

export async function updateSubscription(id: string, input: SubscriptionInput, d: PersonalOSDB = defaultDb): Promise<void> {
  if ((await d.subscriptions.update(id, validateSubscription(input))) === 0) throw new Error("That subscription no longer exists.");
}

export async function setActive(id: string, active: boolean, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.subscriptions.update(id, { active });
}

export async function deleteSubscription(id: string, d: PersonalOSDB = defaultDb): Promise<Subscription | undefined> {
  const existing = await d.subscriptions.get(id);
  if (existing) await d.subscriptions.delete(id);
  return existing;
}

export async function restoreSubscription(sub: Subscription, d: PersonalOSDB = defaultDb): Promise<void> {
  await d.subscriptions.put(sub);
}

export async function listSubscriptions(d: PersonalOSDB = defaultDb): Promise<Subscription[]> {
  return d.subscriptions.toArray();
}
