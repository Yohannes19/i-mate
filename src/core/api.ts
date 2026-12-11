import { db, type PersonalOSDB } from "./db";

/** The personalOS server (a Cloudflare Worker). The app works fully without it. It is used
 * for two optional things: reminders that arrive while the app is closed (it needs each
 * reminder's title and time to fire them), and the cloud AI. Both need an account. */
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

/** What identifies this phone to the server: the account's token, and which of the
 * account's devices this is. */
export interface Session {
  token: string;
  deviceId: string;
}

interface Sent<T> {
  data: T;
  headers: Headers;
}

/** The server speaks two dialects of error: ours ({ error }) and Better Auth's ({ message, code }). */
const ERROR_TEXT: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email or password isn't right.",
  USER_ALREADY_EXISTS: "There is already an account with that email. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "There is already an account with that email. Sign in instead.",
  PASSWORD_TOO_SHORT: "Use a longer password (at least 10 characters).",
  PASSWORD_TOO_LONG: "That password is too long.",
  INVALID_EMAIL: "That doesn't look like an email address.",
};

async function send<T>(
  path: string,
  { method = "GET", body, session, token, headers: extra }: { method?: string; body?: unknown; session?: Session | null; token?: string | null; headers?: Record<string, string> } = {},
  fetchFn: typeof fetch = fetch,
): Promise<Sent<T>> {
  if (!API_URL) throw new ApiError(0, "The server address isn't set up.");
  const bearer = session?.token ?? token;
  let response: Response;
  try {
    response = await fetchFn(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(session ? { "x-device-id": session.deviceId } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string; code?: string };
  if (!response.ok) {
    const text = (data.code && ERROR_TEXT[data.code]) || data.error || data.message;
    if (response.status === 429) throw new ApiError(429, "Too many tries. Wait a minute, then try again.");
    throw new ApiError(response.status, text ?? `The server said ${response.status}.`);
  }
  return { data: data as T, headers: response.headers };
}

async function request<T>(path: string, options?: Parameters<typeof send>[1], fetchFn?: typeof fetch): Promise<T> {
  return (await send<T>(path, options, fetchFn)).data;
}

// --- The account's session, kept in this device's local database -----------------
// (Device-only: never part of a backup, see DEVICE_ONLY_SETTINGS.)

/** The token alone: enough for things that belong to the person, not the device (the AI). */
export async function getToken(d: PersonalOSDB = db): Promise<string | null> {
  const row = await d.settings.get("apiToken");
  return typeof row?.value === "string" ? row.value : null;
}

/** Token and device: what every device-specific call needs. Null when signed out. */
export async function getSession(d: PersonalOSDB = db): Promise<Session | null> {
  const [token, device] = await Promise.all([d.settings.get("apiToken"), d.settings.get("deviceId")]);
  return typeof token?.value === "string" && typeof device?.value === "string"
    ? { token: token.value, deviceId: device.value }
    : null;
}

export async function getEmail(d: PersonalOSDB = db): Promise<string | null> {
  const row = await d.settings.get("accountEmail");
  return typeof row?.value === "string" ? row.value : null;
}

export async function saveSession(token: string, deviceId: string, email: string, d: PersonalOSDB = db): Promise<void> {
  await d.settings.bulkPut([
    { key: "apiToken", value: token },
    { key: "deviceId", value: deviceId },
    { key: "accountEmail", value: email },
  ]);
}

/** Forget the sign-in on this device (the data on the phone is untouched). */
export async function clearSession(d: PersonalOSDB = db): Promise<void> {
  await d.settings.bulkDelete(["apiToken", "deviceId", "accountEmail"]);
}

// --- Calls ----------------------------------------------------------------------

export interface ReminderPayload {
  title: string;
  dueAt: number;
  repeat: string;
  anchorDay: number | null;
  timezone: string;
}

/** Sign-up and sign-in answer with the session token in a header, not in the body. */
async function authenticate(path: string, body: unknown, headers?: Record<string, string>): Promise<string> {
  const { headers: responseHeaders } = await send<unknown>(path, { method: "POST", body, headers });
  const token = responseHeaders.get("set-auth-token");
  if (!token) throw new ApiError(502, "The server didn't return a sign-in token.");
  return token;
}

/** What the owner sees on the admin page (accounts and counts only; see worker/src/admin.ts). */
export interface AdminStats {
  generatedAt: number;
  users: { total: number; newLast7Days: number; activeLast7Days: number };
  devices: { total: number; withNotifications: number };
  ai: {
    dailyLimit: number;
    callsToday: number;
    last7Days: { day: string; calls: number; users: number }[];
    topToday: { email: string; calls: number }[];
  };
}

export interface SyncChange {
  table: string;
  id: string;
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

export const api = {
  /** Your records, kept on the server under your account (see core/sync.ts). */
  syncPush: (token: string, changes: SyncChange[]) => request<{ applied: number; cursor: number }>("/v1/sync/push", { method: "POST", token, body: { changes } }),
  syncPull: (token: string, since: number) =>
    request<{ changes: (SyncChange & { seq: number })[]; cursor: number; more: boolean }>(`/v1/sync/pull?since=${since}`, { token }),
  /** Remove every synced record from the server. Nothing on this phone is touched. */
  syncDelete: (token: string) => request<{ deleted: number }>("/v1/sync", { method: "DELETE", token }),
  /** The owner's numbers. Anyone who isn't listed in ADMIN_EMAILS gets a 404. */
  adminStats: (token: string) => request<AdminStats>("/v1/admin/stats", { token }),
  config: () => request<{ vapidPublicKey: string }>("/v1/config"),

  // Accounts. Creating one needs the invite code from the person who runs the server.
  signUp: (email: string, password: string, inviteCode: string) =>
    authenticate("/api/auth/sign-up/email", { name: email.split("@")[0] || "me", email, password }, { "x-invite-code": inviteCode.trim() }),
  signIn: (email: string, password: string) => authenticate("/api/auth/sign-in/email", { email, password }),
  signOut: (token: string) => request("/api/auth/sign-out", { method: "POST", token, body: {} }),
  createDevice: (token: string) => request<{ deviceId: string }>("/v1/devices", { method: "POST", token }),
  deleteDevice: (session: Session) => request("/v1/device", { method: "DELETE", session }),

  putSubscription: (session: Session, endpoint: string) =>
    request("/v1/push-subscription", { method: "PUT", session, body: { endpoint } }),
  deleteSubscription: (session: Session) => request("/v1/push-subscription", { method: "DELETE", session }),
  putReminder: (session: Session, id: string, payload: ReminderPayload) =>
    request(`/v1/reminders/${encodeURIComponent(id)}`, { method: "PUT", session, body: payload }),
  deleteReminder: (session: Session, id: string) =>
    request(`/v1/reminders/${encodeURIComponent(id)}`, { method: "DELETE", session }),
  testPush: (session: Session) => request<{ result: string }>("/v1/test-push", { method: "POST", session }),
  /** One turn with the cloud AI (optional): the conversation so far and the tools the phone offers.
   * The reply is either an answer, or a request to run tools on this phone (see brain/agent.ts). */
  aiChat: (token: string, body: { contents: unknown[]; tools: unknown[]; allowTools: boolean }) =>
    request<{ kind: "answer"; text: string } | { kind: "calls"; content: unknown; calls: { name: string; args: Record<string, unknown> }[] }>(
      "/v1/ai/chat",
      { method: "POST", token, body },
    ),
};
