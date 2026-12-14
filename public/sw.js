// Very small SW: cache the UI shell + mini.
// (Best-effort; iOS support varies.)
const CACHE = "outfit-shell-garments-v5";
const ASSETS = [
  "/",
  "/mini",
  "/data/townships.json",
  "/styles.css",
  "/app.js",
  "/mini.js",
  "/manifest.webmanifest",
  "/icon.svg",
  "/hills.svg",
  "/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(path => new Request(path, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.map(k => (k.startsWith("outfit-shell-") && k !== CACHE ? caches.delete(k) : null))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Don't cache API responses here (they change). Let Worker API do its own caching.
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !ASSETS.includes(url.pathname)) return;

  event.respondWith(
    caches.match(url.pathname, { cacheName: CACHE }).then(hit => hit || fetch(event.request))
  );
});
