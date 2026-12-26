const CACHE = "mobile-controller-shell-v46";  // Dec 26: Chats  // MBC-027: private Dialer alerts
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./session.js",
  "./tables.js",
  "./plugins.js",
  "./keystorage.js",
  "./keystorage-ui.js",
  "./jobviews.js",
  "./jobsteps.js",
  "./contacts.js",
  "./pushes.js",
  "./financials.js",
  "./financials-ui.js",
  "./financials.css",
  "./imagelib.js",
  "./cropmath.js",
  "./prototype-ui.js",
  "./prototype.css",
  "./callbacks.js",
  "./callbacks-ui.js",
  "./chats-ui.js",
  "./trusted-keys.json",
  "./vendor/dexie.min.js",
  "./vendor/pwa-core.js",
  "./vendor/pwa-core.css",
];

// MBC-031. The pushes kept on this phone. If it cannot be loaded the pushes are still shown, only not kept.
try { importScripts("./pushes.js"); } catch (error) { /* shown, not kept */ }

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

// MBC-002. The Update button posts this so a worker that installed but is
// waiting takes over now rather than on the next cold start.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "skip-waiting") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith("mobile-controller-shell-") && key !== CACHE).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

/* MBC-007, MBC-008. A push from the project's job notifications: shown, and the number on the app's icon set, with the
   app closed. The number is how many notifications are unread; 0 clears it. Setting it is best effort -- the notification is
   shown whatever happens to the number. */
self.addEventListener("push", (event) => {
  let said = {};
  try { said = event.data ? event.data.json() : {}; } catch (error) { said = { body: event.data ? event.data.text() : "" }; }
  if (!said || typeof said !== "object") said = {};

  /* MBC-031. Kept on the phone first, so that it is in Notifications when the app is next opened and a tap can open it. It is shown whatever
     happens to the keeping: a push that is not shown is one the phone may stop allowing. */
  const work = (async () => {
    // Private Dialer content belongs to the authenticated inbox, never the shared local push history.
    const match = /^\/#dialer=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(said.url || "");
    let kept = match ? { id: "dialer-" + match[1] } : null;
    if (!match) try { kept = self.MCPushes ? await self.MCPushes.inbox().add(said) : null; } catch (error) { /* shown, not kept */ }
    await self.registration.showNotification(said.title || "Mobile Controller", {
      body: said.body || said.subtitle || "",
      icon: "./icon-192.png",
      badge: "./icon-192.png",
      ...(match ? { tag: kept.id } : {}),
      data: kept ? { push: kept.id } : {},
    });
    // An app that is open adds it to the list now.
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const tab of open) if (tab.url?.startsWith(self.registration.scope)) tab.postMessage({ type: "push", id: kept ? kept.id : "" });
  })();
  const counted = (async () => {
    if (!Number.isInteger(said.badge) || said.badge < 0 || !self.navigator || !("setAppBadge" in self.navigator)) return;
    try { await (said.badge > 0 ? self.navigator.setAppBadge(said.badge) : self.navigator.clearAppBadge()); } catch (error) { /* not allowed */ }
  })();
  event.waitUntil(Promise.all([work, counted]));
});

// MBC-031. A tap opens the notification the push was for: the app that is open is told which, and the one that is closed is opened with it in the address.
// (The push's own address is not used: it is a Worker address for other sites, and this app lives under its own path.)
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.push ? String(event.notification.data.push) : "";
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const tab of open) {
      if ((tab.url && !tab.url.startsWith(self.registration.scope)) || !("focus" in tab)) continue;
      if (id) tab.postMessage({ type: "open-push", id });
      return tab.focus();
    }
    return self.clients.openWindow(self.registration.scope + (id ? "#push=" + id : ""));
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
          return response;
        })
        .catch(async () => (await caches.match("./index.html")) || Response.error()),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) =>
      cached || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }),
    ),
  );
});
