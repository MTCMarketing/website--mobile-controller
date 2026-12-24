const CACHE = "mobile-controller-shell-v41";  // bumped: in the viewer the picture is free, the bars and background are locked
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
  "./financials.js",
  "./financials-ui.js",
  "./financials.css",
  "./imagelib.js",
  "./cropmath.js",
  "./prototype-ui.js",
  "./prototype.css",
  "./callbacks.js",
  "./callbacks-ui.js",
  "./trusted-keys.json",
  "./vendor/dexie.min.js",
  "./vendor/pwa-core.js",
  "./vendor/pwa-core.css",
];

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

  const shown = self.registration.showNotification(said.title || "Mobile Controller", {
    body: said.body || "",
    icon: "./icon-192.png",
    badge: "./icon-192.png",
  });
  const counted = (async () => {
    if (!Number.isInteger(said.badge) || said.badge < 0 || !self.navigator || !("setAppBadge" in self.navigator)) return;
    try { await (said.badge > 0 ? self.navigator.setAppBadge(said.badge) : self.navigator.clearAppBadge()); } catch (error) { /* not allowed */ }
  })();
  event.waitUntil(Promise.all([shown, counted]));
});

// A tap opens the app, or brings the one that is open to the front. The push's own address is not used: it is a Worker
// address for other sites, and this app lives under its own path.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
    for (const tab of open) if ("focus" in tab) return tab.focus();
    return self.clients.openWindow(self.registration.scope);
  }));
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
