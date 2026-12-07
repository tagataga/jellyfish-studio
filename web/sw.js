/**
 * FP-30X Piano Studio 移动端离线缓存 Service Worker
 * 缓存移动版核心界面、五线谱 SVG 渲染器与钢琴音频引擎，保证地铁/外出断网照常刷题与记手账。
 */

const CACHE_NAME = "fp30x-mobile-v1";
const PRECACHE_URLS = [
  "/mobile.html",
  "/manifest.webmanifest",
  "/css/mobile.css",
  "/js/mobile-app.js",
  "/js/audio-engine.js",
  "/js/staff-svg.js",
  "/assets/icon-192.png",
  "/assets/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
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
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) {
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
