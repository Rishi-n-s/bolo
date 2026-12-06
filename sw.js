// ============================================================================
// sw.js — Bolo Service Worker (Fast Stale-While-Revalidate PWA Shell)
// ============================================================================

const CACHE_NAME = "bolo-shell-v24";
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
  // Only cache same-origin app shell assets; let Firebase, Supabase, MediaPipe, and YouTube go direct
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(event.request);
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
