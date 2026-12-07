/**
 * Jellyfish Studio 全离线 PWA Service Worker（兼容根路径与 /piano/ 反向代理前缀）
 * - 完整预缓存演奏台、识谱、手账、谱库、PDF.js 离线内核与全部图标
 * - 独立永久缓存三层施坦威音频包（fp30x-steinway-samples-v1），刷新壳版本时保留音源不重下
 * - 支持忽略查询参数（ignoreSearch）与导航兜底回退，彻底消除断网冷启动白屏
 */

const CACHE_NAME = "jellyfish-shell-v25";
const SAMPLE_CACHE_NAME = "fp30x-steinway-samples-v1";
const REL_ASSETS = [
  "./",
  "index.html",
  "mobile.html",
  "ipad.html",
  "manifest.webmanifest",
  "css/studio.css",
  "css/mobile.css",
  "js/app.js",
  "js/stage-module.js",
  "js/demo-repertoire.js",
  "js/export-utils.js",
  "js/piano-keyboard.js",
  "js/midi-bridge.js",
  "js/audio-engine.js",
  "js/staff-svg.js",
  "js/quiz-module.js",
  "js/memory-module.js",
  "js/library-module.js",
  "js/roulette-module.js",
  "js/mobile-app.js",
  "vendor/pdfjs/pdf.min.js",
  "vendor/pdfjs/pdf.worker.min.js",
  "vendor/qrcode.min.js",
  "assets/apple-touch-icon.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/demos/ravel_pavane.mid",
  "assets/demos/ravel_ondine.mid",
  "assets/demos/debussy_reflets.mid",
  "assets/demos/chopin_ballade_1.mid",
  "assets/demos/chopin_barcarolle.mid",
  "assets/demos/chopin_op10_12.mid",
  "assets/demos/liszt_campanella.mid",
  "assets/demos/rach_op23_4.mid",
  "assets/demos/beethoven_op13_2.mid",
  "assets/demos/beethoven_op27_3.mid",
  "assets/demos/schubert_op90_3.mid",
  "assets/demos/mozart_k331_3.mid",
  "assets/demos/bach_bwv846.mid",
];

self.addEventListener("install", (event) => {
  const scopeUrl = self.registration.scope;
  const urls = REL_ASSETS.map((p) => new URL(p, scopeUrl).toString());
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(urls.map((u) => cache.add(u)))
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== SAMPLE_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.pathname.includes("/api/")) {
    return;
  }

  // 三层施坦威采样音频永久 Cache-First 缓存，联网加载一次后断网零延迟发声
  if (url.pathname.includes("/assets/samples/")) {
    event.respondWith(
      caches.open(SAMPLE_CACHE_NAME).then((cache) =>
        cache.match(event.request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((resp) => {
            if (resp && resp.ok && url.origin === self.location.origin) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // 页面导航请求：网络优先，断网或连不上家庭电脑时无缝回退离线缓存壳
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((resp) => {
          if (resp && resp.ok && url.origin === self.location.origin) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return resp;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const exact = await cache.match(event.request, { ignoreSearch: true });
          if (exact) return exact;
          const fallbackName = url.pathname.endsWith("mobile.html")
            ? "mobile.html"
            : url.pathname.endsWith("ipad.html")
              ? "ipad.html"
              : "index.html";
          return cache.match(new URL(fallbackName, self.registration.scope).toString(), { ignoreSearch: true });
        })
    );
    return;
  }

  // 静态 JS / CSS / PDF.js / 图标：Stale-While-Revalidate + 忽略查询参数，离线瞬开
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request, { ignoreSearch: true }).then((cached) => {
        const networkFetch = fetch(event.request)
          .then((resp) => {
            if (resp && resp.ok && url.origin === self.location.origin) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    )
  );
});
