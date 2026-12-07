/**
 * FP-30X Piano Studio 移动端离线缓存 Service Worker（兼容根路径与 /piano/ 反向代理前缀）
 */

const CACHE_NAME = "fp30x-mobile-v3";
const REL_ASSETS = [
  "mobile.html",
  "manifest.webmanifest",
  "css/mobile.css",
  "js/mobile-app.js",
  "js/roulette-module.js",
  "js/audio-engine.js",
  "js/staff-svg.js",
  "assets/icon-192.png",
  "assets/icon-512.png",
];

self.addEventListener("install", (event) => {
  const scopeUrl = self.registration.scope;
  const urls = REL_ASSETS.map((p) => new URL(p, scopeUrl).toString());
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(urls)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.includes("/api/")) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((resp) => {
          if (resp && resp.ok && url.origin === self.location.origin) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
