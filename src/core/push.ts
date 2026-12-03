import { api, ApiError, API_URL, clearPairing, getToken, savePairing } from "./api";
import { isInstalled, isIOS } from "./device";

/** Push notifications: asking permission, subscribing, pairing with the server. */

export type PushSupport =
  | "ready"
  | "needs-install" // iPhone: only the installed (home-screen) app can receive push
  | "unsupported"
  | "not-configured"; // no server address in this build (local development)

export function pushSupport(): PushSupport {
  if (!API_URL) return "not-configured";
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // On iPhone, push exists only for an app added to the Home Screen: in a Safari tab
  // the browser doesn't even offer the API, so say what to do instead of "unsupported".
  if (isIOS() && !isInstalled()) return "needs-install";
  return capable ? "ready" : "unsupported";
}

/** Push services want the key as bytes, and we hold it as base64url text. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64Url.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export type EnableResult =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "denied" | "bad-code" | "unreachable" | "failed"; message: string };

/** Turn notifications on for this device.
 *
 * Order matters on iPhone: permission must be requested straight from the tap that
 * started this, before any network call, or Safari refuses to show the prompt. */
export async function enableNotifications(pairingCode: string | null): Promise<EnableResult> {
  if (pushSupport() !== "ready") {
    return { ok: false, reason: "unsupported", message: "This device can't receive notifications from here." };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      reason: "denied",
      message: "Notifications are blocked. Allow them for personalOS in your phone's settings, then try again.",
    };
  }

  try {
    let token = await getToken();
    if (!token) {
      if (!pairingCode) return { ok: false, reason: "bad-code", message: "Enter your pairing code." };
      const paired = await api.register(pairingCode.trim());
      await savePairing(paired.token, paired.deviceId);
      token = paired.token;
    }

    const { vapidPublicKey } = await api.config();
    const registration = await navigator.serviceWorker.ready;
    const key = urlBase64ToUint8Array(vapidPublicKey);
    let subscription = await registration.pushManager.getSubscription();
    try {
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch {
      // An old subscription made with a different key blocks a new one: replace it.
      await (await registration.pushManager.getSubscription())?.unsubscribe();
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    await api.putSubscription(token, subscription.endpoint);
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        await clearPairing();
        return { ok: false, reason: "bad-code", message: "That pairing code isn't right." };
      }
      if (error.status === 0) return { ok: false, reason: "unreachable", message: error.message };
      return { ok: false, reason: "failed", message: error.message };
    }
    return { ok: false, reason: "failed", message: "Couldn't turn notifications on. Try again." };
  }
}

export async function disableNotifications(): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const token = await getToken();
  if (token) await api.deleteSubscription(token).catch(() => {}); // best effort: we are leaving anyway
}

export async function sendTestNotification(): Promise<{ ok: true } | { ok: false; message: string }> {
  const token = await getToken();
  if (!token) return { ok: false, message: "Turn on notifications first." };
  try {
    await api.testPush(token);
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) await clearPairing();
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Couldn't send the test." };
  }
}

export interface NotificationStatus {
  support: PushSupport;
  permission: NotificationPermission | "n/a";
  paired: boolean;
  subscribed: boolean;
}

export async function readStatus(): Promise<NotificationStatus> {
  const support = pushSupport();
  if (support !== "ready") return { support, permission: "n/a", paired: false, subscribed: false };
  const registration = await navigator.serviceWorker.ready;
  return {
    support,
    permission: Notification.permission,
    paired: (await getToken()) !== null,
    subscribed: (await registration.pushManager.getSubscription()) !== null,
  };
}
