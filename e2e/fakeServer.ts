import type { BrowserContext, Page } from "@playwright/test";

export const API = "https://personalos-api.joeabrha.workers.dev";
export const GOOD_CODE = "good-code";
export const TOKEN = "tok-e2e";
export const DEVICE = "dev-e2e";
export const EMAIL = "me@example.test";
export const PASSWORD = "a long enough password";

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** A stand-in for the real server, living inside the browser test. It never touches
 * the real Worker, so tests can't send real notifications or pollute real data. */
export class FakeServer {
  calls: Call[] = [];
  reminders = new Map<string, Record<string, unknown>>();
  endpoint: string | null = null;
  inbox: { id: string; title: string; createdAt: number }[] = [];
  /** Make the server unreachable (as if the phone had no signal). */
  down = false;
  /** Accounts created so far: email -> password. */
  accounts = new Map<string, string>();
  /** Devices the server has registered. */
  devices = new Set<string>();
  /** How the fake "ask the cloud AI" endpoint behaves. */
  ai: "ok" | "unset" | "busy" | "tools" = "ok";
  /** Whether the signed-in account may see the admin numbers. */
  admin = false;
  /** Synced records by "table|id": what the real server keeps per account. */
  records = new Map<string, { table: string; id: string; updatedAt: number; deleted: boolean; data: unknown; seq: number }>();
  seq = 0;
  /** Every conversation the app sent to the AI endpoint, in order. */
  chats: { contents: { role: string; parts: Record<string, any>[] }[]; tools: { name: string }[]; allowTools: boolean }[] = [];

  async install(context: BrowserContext) {
    // context.route also covers the service worker's own requests.
    await context.route(`${API}/**`, async (route) => {
      const request = route.request();
      const origin = request.headers().origin ?? "*";
      const cors = {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
        "access-control-allow-headers": "authorization, content-type, x-device-id, x-invite-code",
        "access-control-expose-headers": "set-auth-token",
        vary: "origin",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (this.down) return route.abort("failed");

      const url = new URL(request.url());
      const body = request.postData() ? JSON.parse(request.postData()!) : undefined;
      this.calls.push({ method: request.method(), path: url.pathname, body });
      const send = (status: number, data: unknown) =>
        route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(data) });

      if (url.pathname === "/v1/config") return send(200, { vapidPublicKey: "AQIDBAUGBwgJ" });
      // Accounts (the real server uses Better Auth; this speaks the same dialect).
      const withToken = (status: number, data: unknown) =>
        route.fulfill({ status, headers: { ...cors, "content-type": "application/json", "set-auth-token": TOKEN }, body: JSON.stringify(data) });
      if (url.pathname === "/api/auth/sign-up/email") {
        if (request.headers()["x-invite-code"] !== GOOD_CODE) return send(403, { error: "That invite code isn't right." });
        if (String(body.password).length < 10) return send(400, { code: "PASSWORD_TOO_SHORT", message: "Password too short" });
        if (this.accounts.has(body.email)) return send(422, { code: "USER_ALREADY_EXISTS", message: "User already exists" });
        this.accounts.set(body.email, body.password);
        return withToken(200, { user: { email: body.email } });
      }
      if (url.pathname === "/api/auth/sign-in/email") {
        return this.accounts.get(body.email) === body.password
          ? withToken(200, { user: { email: body.email } })
          : send(401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
      }
      const signedIn = request.headers().authorization === `Bearer ${TOKEN}`;
      if (url.pathname === "/api/auth/sign-out") return send(200, { success: true });
      if (!signedIn) return send(401, { error: "Sign in again." });
      if (url.pathname === "/v1/admin/stats") {
        if (!this.admin) return send(404, { error: "Not found." });
        return send(200, {
          generatedAt: Date.parse("2026-12-06T09:30:00Z"),
          users: { total: 3, newLast7Days: 1, activeLast7Days: 2 },
          devices: { total: 4, withNotifications: 2 },
          ai: {
            dailyLimit: 100,
            callsToday: 12,
            last7Days: [{ day: "2026-12-05", calls: 5, users: 1 }, { day: "2026-12-06", calls: 12, users: 2 }],
            topToday: [{ email: "owner@example.test", calls: 8 }, { email: "friend@example.test", calls: 4 }],
          },
        });
      }
      if (url.pathname === "/v1/sync/push" && request.method() === "POST") {
        for (const c of body.changes) {
          const key = `${c.table}|${c.id}`;
          const existing = this.records.get(key);
          if (existing && c.updatedAt < existing.updatedAt) continue; // the later change wins, as on the real server
          this.records.set(key, { ...c, seq: ++this.seq });
        }
        return send(200, { applied: body.changes.length, cursor: this.seq });
      }
      if (url.pathname === "/v1/sync/pull") {
        const since = Number(url.searchParams.get("since") ?? 0);
        const all = [...this.records.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
        const page = all.slice(0, 500);
        return send(200, { changes: page, cursor: page.length ? page[page.length - 1].seq : since, more: all.length > page.length });
      }
      if (url.pathname === "/v1/sync" && request.method() === "DELETE") {
        const deleted = this.records.size;
        this.records.clear();
        return send(200, { deleted });
      }
      if (url.pathname === "/v1/devices") {
        this.devices.add(DEVICE);
        return send(201, { deviceId: DEVICE });
      }
      if (url.pathname === "/v1/ai/chat") {
        if (this.ai === "unset") return send(503, { error: "The AI isn't set up on the server yet." });
        if (this.ai === "busy") return send(503, { error: "The AI is busy. Try again in a minute." });
        this.chats.push(body);
        const lookup = body.contents.at(-1).parts.find((p: Record<string, any>) => p.functionResponse)?.functionResponse;
        if (lookup) return send(200, { kind: "answer", text: `Gemini says, from ${lookup.name}: ${JSON.stringify(lookup.response)}` });
        if (this.ai === "tools") {
          // Play Gemini: ask the phone to look something up first.
          const call = { name: "get_spending", args: {} };
          return send(200, { kind: "calls", content: { role: "model", parts: [{ functionCall: call, thoughtSignature: "sig-e2e" }] }, calls: [call] });
        }
        return send(200, { kind: "answer", text: `Gemini says: ${body.contents[0].parts.at(-1).text}` });
      }
      // Everything below is about one registered device of this account.
      if (request.headers()["x-device-id"] !== DEVICE || !this.devices.has(DEVICE)) {
        return send(401, { error: "This device isn't registered. Sign in again." });
      }
      if (url.pathname === "/v1/device") {
        this.devices.delete(DEVICE);
        this.reminders.clear();
        this.endpoint = null;
        return send(200, { ok: true });
      }
      if (url.pathname === "/v1/push-subscription") {
        this.endpoint = request.method() === "PUT" ? body.endpoint : null;
        return send(200, { ok: true });
      }
      const reminder = /^\/v1\/reminders\/(.+)$/.exec(url.pathname);
      if (reminder) {
        const id = decodeURIComponent(reminder[1]);
        if (request.method() === "PUT") this.reminders.set(id, body);
        else this.reminders.delete(id);
        return send(200, { ok: true });
      }
      if (url.pathname === "/v1/inbox/claim") {
        const items = this.inbox;
        this.inbox = [];
        return send(200, { items });
      }
      if (url.pathname === "/v1/test-push") {
        this.inbox.push({ id: `test-${this.calls.length}`, title: "Test: notifications are working.", createdAt: Date.now() });
        return send(200, { result: "sent" });
      }
      return send(404, { error: "Not found." });
    });
  }

  callsTo(method: string, path: RegExp | string) {
    return this.calls.filter((c) => c.method === method && (typeof path === "string" ? c.path === path : path.test(c.path)));
  }
}

/** Pretend to be a browser that supports push, so the permission prompt and the
 * subscription can be tested without a real Apple or Google push service. */
export async function stubPush(page: Page, permission: "granted" | "denied" | "default" = "default") {
  await page.addInitScript((initial) => {
    let state: string = initial;
    Object.defineProperty(Notification, "permission", { get: () => state, configurable: true });
    Notification.requestPermission = async () => {
      if (state === "default") state = "granted"; // the person taps Allow
      return state as NotificationPermission;
    };
    let subscription: { endpoint: string; unsubscribe: () => Promise<boolean> } | null = null;
    const manager = {
      getSubscription: async () => subscription,
      subscribe: async () => {
        subscription = {
          endpoint: "https://push.example.test/e2e-endpoint",
          unsubscribe: async () => ((subscription = null), true),
        };
        return subscription;
      },
    };
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { get: () => manager, configurable: true });
  }, permission);
}
