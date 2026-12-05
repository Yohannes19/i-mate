import { db, type PersonalOSDB } from "./db";

/** The personalOS server (a Cloudflare Worker). Only reminders use it: it needs the
 * title and time so it can fire them while the app is closed. */
export const API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
  /** A network failure or a server hiccup: worth retrying later. */
  get transient(): boolean {
    return this.status === 0 || this.status >= 500 || this.status === 408 || this.status === 429;
  }
}

async function request<T>(
  path: string,
  { method = "GET", body, token }: { method?: string; body?: unknown; token?: string | null } = {},
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  if (!API_URL) throw new ApiError(0, "The server address isn't set up.");
  let response: Response;
  try {
    response = await fetchFn(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? `The server said ${response.status}.`);
  return data as T;
}

// --- The device's pairing, kept in the local database -------------------------

export async function getToken(d: PersonalOSDB = db): Promise<string | null> {
  const row = await d.settings.get("apiToken");
  return typeof row?.value === "string" ? row.value : null;
}

export async function savePairing(token: string, deviceId: string, d: PersonalOSDB = db): Promise<void> {
  await d.settings.bulkPut([
    { key: "apiToken", value: token },
    { key: "deviceId", value: deviceId },
  ]);
}

export async function clearPairing(d: PersonalOSDB = db): Promise<void> {
  await d.settings.bulkDelete(["apiToken", "deviceId"]);
}

// --- Calls ----------------------------------------------------------------------

export interface ReminderPayload {
  title: string;
  dueAt: number;
  repeat: string;
  anchorDay: number | null;
  timezone: string;
}

export const api = {
  config: () => request<{ vapidPublicKey: string }>("/v1/config"),
  register: (pairingCode: string) =>
    request<{ deviceId: string; token: string }>("/v1/register", { method: "POST", body: { pairingCode } }),
  putSubscription: (token: string, endpoint: string) =>
    request("/v1/push-subscription", { method: "PUT", token, body: { endpoint } }),
  deleteSubscription: (token: string) => request("/v1/push-subscription", { method: "DELETE", token }),
  putReminder: (token: string, id: string, payload: ReminderPayload) =>
    request(`/v1/reminders/${encodeURIComponent(id)}`, { method: "PUT", token, body: payload }),
  deleteReminder: (token: string, id: string) =>
    request(`/v1/reminders/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  testPush: (token: string) => request<{ result: string }>("/v1/test-push", { method: "POST", token }),
  /** Ask the cloud AI (optional). `context` is the text summary of the modules the person approved. */
  askAi: (token: string, question: string, context: string) =>
    request<{ answer: string }>("/v1/ai/ask", { method: "POST", token, body: { question, context } }),
};
