/// <reference lib="webworker" />
import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { db } from "./core/db";

declare const self: ServiceWorkerGlobalScope;

// --- Offline: cache the whole app on first visit -------------------------------
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// Every in-app address serves the app, so a refresh on /fitness works offline too.
registerRoute(new NavigationRoute(createHandlerBoundToURL("/index.html")));
self.skipWaiting();
clientsClaim();

// --- Push: show a reminder when the server wakes us -----------------------------
//
// The push message itself carries NO text. It only means "something is waiting".
// We ask the server for the text, so reminder wording never passes through Apple's
// or Google's push services.

const API_URL = import.meta.env.VITE_API_URL as string | undefined;

interface Waiting {
  id: string;
  title: string;
}

async function fetchWaiting(): Promise<Waiting[]> {
  try {
    // The same sign-in the app uses: the account's token, and which of its devices this is.
    const [token, deviceId] = (await Promise.all([db.settings.get("apiToken"), db.settings.get("deviceId")])).map((r) => r?.value);
    if (!API_URL || typeof token !== "string" || typeof deviceId !== "string") return [];
    const response = await fetch(`${API_URL}/v1/inbox/claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "x-device-id": deviceId },
    });
    if (!response.ok) return [];
    return ((await response.json()) as { items: Waiting[] }).items;
  } catch {
    return [];
  }
}

async function showWaiting(): Promise<void> {
  const waiting = await fetchWaiting();
  // Browsers require every push to show a notification. If the text can't be
  // fetched (no signal), show a plain one rather than nothing.
  const items = waiting.length > 0 ? waiting : [{ id: "generic", title: "You have a reminder" }];
  await Promise.all(
    items.map((item) =>
      self.registration.showNotification(item.title, {
        body: "personalOS reminder",
        tag: item.id, // the same reminder never shows twice
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: "/reminders" },
      }),
    ),
  );
}

self.addEventListener("push", (event) => event.waitUntil(showWaiting()));

// Tapping the notification opens the app on the reminders (reusing an open window).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | undefined)?.url ?? "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const window of windows) {
        if ("focus" in window) {
          await window.focus();
          if ("navigate" in window) await window.navigate(url).catch(() => {});
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
