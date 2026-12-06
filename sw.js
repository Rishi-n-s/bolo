// ============================================================================
// sw.js — Bolo Service Worker (Fresh Network-First Shell + Offline Cache)
// ============================================================================

const CACHE_NAME = "bolo-shell-v26";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./app-config.js",
  "./media-storage.js",
  "./calls-webrtc.js",
  "./cv-effects.js",
  "./watch-together.js",
  "./sakuga-fx.js",
  "./vendor/sakuga-vfx/button.js",
  "./vendor/sakuga-vfx/tabs.js",
  "./vendor/sakuga-vfx/progress.js",
  "./vendor/sakuga-vfx/slider.js",
  "./vendor/sakuga-vfx/toast.js",
  "./manifest.json",
  "./icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML/JS/CSS so mobile devices always get latest fixes immediately;
  // fall back to cache seamlessly when offline.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
