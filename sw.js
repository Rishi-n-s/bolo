// ============================================================================
// sw.js — Bolo Service Worker (Home-Screen PWA Shell)
// ============================================================================

const CACHE_NAME = "bolo-shell-v18";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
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
  "./app-config.js",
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
  // Never intercept live Firebase, Supabase, or YouTube IFrame API traffic
  if (
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("firebaseio.com") ||
    url.hostname.includes("firebasestorage.app") ||
    url.hostname.includes("supabase.co") ||
    url.hostname.includes("youtube.com") ||
    url.hostname.includes("ytimg.com")
  ) {
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
