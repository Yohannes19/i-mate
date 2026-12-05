import type { BrowserContext, Page } from "@playwright/test";

export const API = "https://personalos-api.joeabrha.workers.dev";
export const GOOD_CODE = "good-code";
export const TOKEN = "tok-e2e";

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
  /** How the fake "ask the cloud AI" endpoint behaves. */
  ai: "ok" | "unset" | "busy" = "ok";
  askedWith: { question: string; context: string }[] = [];

  async install(context: BrowserContext) {
    // context.route also covers the service worker's own requests.
    await context.route(`${API}/**`, async (route) => {
      const request = route.request();
      const origin = request.headers().origin ?? "*";
      const cors = {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
        "access-control-allow-headers": "authorization, content-type",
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
      if (url.pathname === "/v1/register") {
        return body?.pairingCode === GOOD_CODE
          ? send(201, { deviceId: "dev-e2e", token: TOKEN })
          : send(401, { error: "That pairing code isn't right." });
      }
      if (request.headers().authorization !== `Bearer ${TOKEN}`) {
        return send(401, { error: "Sign in again: this device isn't paired." });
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
      if (url.pathname === "/v1/ai/ask") {
        if (this.ai === "unset") return send(503, { error: "The AI isn't set up on the server yet." });
        if (this.ai === "busy") return send(503, { error: "The AI is busy. Try again in a minute." });
        this.askedWith.push({ question: body.question, context: body.context });
        return send(200, { answer: `Gemini says: ${body.question}` });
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
