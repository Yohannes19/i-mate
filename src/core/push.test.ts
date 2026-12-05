import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as apiModule from "./api";
import { ApiError, clearSession, getSession, getToken, saveSession } from "./api";
import { enableNotifications, pushSupport, sendTestNotification, urlBase64ToUint8Array } from "./push";

interface FakeSub { endpoint: string; unsubscribe: () => Promise<boolean> }

function stubBrowser(opts: { ios?: boolean; installed?: boolean; permission?: NotificationPermission; existing?: FakeSub | null; subscribeFails?: number } = {}) {
  const order: string[] = [];
  let subscribeFails = opts.subscribeFails ?? 0;
  let current = opts.existing ?? null;
  const subscribe = vi.fn(async (o: { applicationServerKey: Uint8Array }) => {
    order.push("subscribe");
    if (subscribeFails-- > 0) throw new Error("different key");
    current = { endpoint: "https://push.example.test/sub-1", unsubscribe: async () => ((current = null), true) };
    return Object.assign(current, { o });
  });
  const registration = { pushManager: { getSubscription: vi.fn(async () => current), subscribe } };
  vi.stubGlobal("navigator", {
    userAgent: opts.ios ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" : "Mozilla/5.0 (Windows NT 10.0)",
    serviceWorker: { ready: Promise.resolve(registration) },
    standalone: opts.installed ?? false,
  });
  const notification = {
    permission: "default",
    requestPermission: vi.fn(async () => {
      order.push("permission");
      return opts.permission ?? "granted";
    }),
  };
  // In a real browser Notification is a property of window as well as a global.
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("window", {
    PushManager: class {},
    Notification: notification,
    matchMedia: () => ({ matches: opts.installed ?? false }),
  });
  return { order, subscribe, registration };
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await clearSession();
});
afterEach(() => vi.unstubAllGlobals());

const SESSION = { token: "t1", deviceId: "d1" };
const signIn = () => saveSession(SESSION.token, SESSION.deviceId, "me@example.test");

const mockApi = () => {
  const config = vi.spyOn(apiModule.api, "config").mockResolvedValue({ vapidPublicKey: "AQIDBAUGBwgJ" });
  const put = vi.spyOn(apiModule.api, "putSubscription").mockResolvedValue(undefined as never);
  return { config, put };
};

describe("support", () => {
  it("is ready in a normal browser", () => {
    stubBrowser();
    expect(pushSupport()).toBe("ready");
  });
  it("tells an iPhone in a Safari tab to install the app first", () => {
    stubBrowser({ ios: true, installed: false });
    expect(pushSupport()).toBe("needs-install");
  });
  it("is ready on an iPhone once installed to the Home Screen", () => {
    stubBrowser({ ios: true, installed: true });
    expect(pushSupport()).toBe("ready");
  });
  it("is unsupported when the browser has no push", () => {
    stubBrowser();
    vi.stubGlobal("window", { Notification: {}, matchMedia: () => ({ matches: false }) }); // no PushManager
    expect(pushSupport()).toBe("unsupported");
  });
});

describe("turning notifications on", () => {
  it("asks permission FIRST, before any network call (iPhone insists on this)", async () => {
    const { order } = stubBrowser();
    await signIn();
    const { config, put } = mockApi();
    config.mockImplementation(async () => (order.push("config"), { vapidPublicKey: "AQIDBAUGBwgJ" }));
    put.mockImplementation(async () => void order.push("putSubscription"));
    expect(await enableNotifications()).toEqual({ ok: true });
    expect(order).toEqual(["permission", "config", "subscribe", "putSubscription"]);
  });

  it("stops at once if permission is refused, touching nothing", async () => {
    stubBrowser({ permission: "denied" });
    await signIn();
    const { config, put } = mockApi();
    expect(await enableNotifications()).toMatchObject({ ok: false, reason: "denied" });
    expect(config).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("refuses to proceed on an iPhone that hasn't installed the app", async () => {
    stubBrowser({ ios: true, installed: false });
    await signIn();
    const { put } = mockApi();
    expect(await enableNotifications()).toMatchObject({ ok: false, reason: "unsupported" });
    expect(Notification.requestPermission).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("needs a signed-in account, and sends nothing without one", async () => {
    stubBrowser();
    const { put } = mockApi();
    expect(await enableNotifications()).toMatchObject({ ok: false, reason: "signed-out", message: "Sign in first." });
    expect(put).not.toHaveBeenCalled();
  });

  it("an expired sign-in is reported plainly and forgotten, so the person is asked to sign in again", async () => {
    stubBrowser();
    await signIn();
    const { put } = mockApi();
    put.mockRejectedValue(new ApiError(401, "Sign in again."));
    expect(await enableNotifications()).toMatchObject({ ok: false, reason: "signed-out", message: "Your sign-in has expired. Sign in again." });
    expect(await getSession()).toBeNull();
    expect(await getToken()).toBeNull();
  });

  it("subscribes with the server's key and sends the address under this device's session", async () => {
    const { subscribe } = stubBrowser();
    await signIn();
    const { put } = mockApi();
    await enableNotifications();
    const options = subscribe.mock.calls[0][0] as { userVisibleOnly: boolean; applicationServerKey: Uint8Array };
    expect(options.userVisibleOnly).toBe(true);
    expect(options.applicationServerKey).toBeInstanceOf(Uint8Array);
    expect(put).toHaveBeenCalledWith(SESSION, "https://push.example.test/sub-1");
  });

  it("replaces an old subscription made with a different key", async () => {
    stubBrowser({ existing: null, subscribeFails: 1 });
    await signIn();
    mockApi();
    // The first subscribe fails (old key), the second succeeds.
    expect(await enableNotifications()).toEqual({ ok: true });
  });

  it("reports an unreachable server as such", async () => {
    stubBrowser();
    await signIn();
    const { config } = mockApi();
    config.mockRejectedValue(new ApiError(0, "Can't reach the server. Check your connection."));
    expect(await enableNotifications()).toMatchObject({ ok: false, reason: "unreachable" });
  });
});

describe("test notification", () => {
  it("needs the device to be signed in", async () => {
    expect(await sendTestNotification()).toMatchObject({ ok: false });
  });
  it("asks the server to send one, as this device", async () => {
    await signIn();
    const test = vi.spyOn(apiModule.api, "testPush").mockResolvedValue({ result: "sent" });
    expect(await sendTestNotification()).toEqual({ ok: true });
    expect(test).toHaveBeenCalledWith(SESSION);
  });
  it("forgets a sign-in the server rejects", async () => {
    await signIn();
    vi.spyOn(apiModule.api, "testPush").mockRejectedValue(new ApiError(401, "Sign in again"));
    await sendTestNotification();
    expect(await getSession()).toBeNull();
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes URL-safe base64, with or without padding", () => {
    expect([...urlBase64ToUint8Array("AQID")]).toEqual([1, 2, 3]);
    expect([...urlBase64ToUint8Array("AQI")]).toEqual([1, 2]);
    expect([...urlBase64ToUint8Array("_-8")]).toEqual([255, 239]); // - and _ instead of + and /
  });
  it("decodes a real 65-byte public key", () => {
    const key = "BA_ZyKqyGdzT-CNdV6pdF1FZQ3TtUDj3Bsgnb3aot5-hJsd8C4KfL35jfksF658okZ1nlynMVZORDzlXZQLbmj0";
    const bytes = urlBase64ToUint8Array(key);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4); // the uncompressed-point marker
  });
});
