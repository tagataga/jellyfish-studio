const SCOPE = new URL(self.registration.scope);
const SHELL_CACHE = "jf-shell-mitnc-v10";
const MEDIA_CACHE = "jf-samples-v3-iowa-clean";
const OLD_CACHE = /^(?:jf-shell-|jf-samples-v|jellyfish-shell-v|fp30x-steinway-samples-v)/;
const REL_ASSETS = [
  "./",
  "manifest.webmanifest",
  "assets/apple-touch-icon.png?v=2",
  "assets/icon-192.png?v=2",
  "assets/icon-512.png?v=2",
  "assets/samples/v3-iowa-clean/manifest.json",
  "css/studio.css",
  "css/keyboard-concert.css",
  "js/core/audio-engine.js",
  "js/core/chord-detector.js",
  "js/core/demo-repertoire.js",
  "js/core/repertoire-packs.js",
  "js/core/event-bus.js",
  "js/core/keyboard-geometry.js",
  "js/core/midi-input.js",
  "js/core/metronome.js",
  "js/core/notation.js",
  "js/core/piano-controller.js",
  "js/core/transport.js",
  "js/midi-bridge.js",
  "js/player-runtime.js",
  "js/ui/app.js",
  "js/ui/dock-controls.js",
  "js/ui/export-utils.js",
  "js/ui/i18n.js",
  "js/ui/keyboard-view.js",
  "js/ui/metronome-panel.js",
  "js/ui/lifecycle.js",
  "js/ui/pack-store.js",
  "js/ui/prefs.js",
  "js/ui/settings-view.js",
  "js/ui/staff-svg.js",
  "js/ui/stage-view.js",
  "vendor/pdfjs/pdf.min.js",
  "vendor/pdfjs/pdf.worker.min.js"
];
const DEMO_ASSETS = [
  "assets/demos/bach_bwv846.mid",
  "assets/demos/beethoven_op13_2.mid",
  "assets/demos/beethoven_op27_3.mid",
  "assets/demos/chopin_ballade_1.mid",
  "assets/demos/chopin_barcarolle.mid",
  "assets/demos/chopin_op10_12.mid",
  "assets/demos/debussy_reflets.mid",
  "assets/demos/liszt_campanella.mid",
  "assets/demos/mozart_k331_3.mid",
  "assets/demos/rach_op23_4.mid",
  "assets/demos/ravel_ondine.mid",
  "assets/demos/ravel_pavane.mid",
  "assets/demos/schubert_op90_3.mid",
  "assets/demos/ravel_barque.mid",
  "assets/demos/ravel_alborada.mid",
  "assets/demos/debussy_pour_le_piano_1.mid",
  "assets/demos/chopin_ballade_4.mid",
  "assets/demos/chopin_berceuse.mid",
  "assets/demos/chopin_op10_3.mid",
  "assets/demos/schubert_op90_4.mid",
  "assets/demos/schumann_arabeske.mid",
  "assets/demos/brahms_op118_2.mid",
  "assets/demos/chopin_op25_11.mid",
  "assets/demos/chopin_polonaise_53.mid",
  "assets/demos/liszt_gondoliera.mid",
  "assets/demos/liszt_s145_2.mid",
  "assets/demos/liszt_mephisto.mid",
  "assets/demos/rach_op23_6.mid",
  "assets/demos/rach_op32_5.mid",
  "assets/demos/scriabin_op8_11.mid",
  "assets/demos/glinka_lark.mid",
  "assets/demos/beethoven_op13_3.mid",
  "assets/demos/beethoven_op31_2_3.mid",
  "assets/demos/mozart_k475.mid",
  "assets/demos/haydn_hob49_1.mid",
  "assets/demos/bach_bwv846_fugue.mid",
  "assets/demos/bach_italian.mid"
];
const MANIFEST = "assets/samples/v3-iowa-clean/manifest.json";
const AUDIO_PATH = /^assets\/samples\/v3-iowa-clean\/(?:pp|mf|ff)\/[A-G](?:b)?[0-8]\.mp3$/;
const MIDI_PATH = /^assets\/demos\/[a-z][a-z0-9_]*\.mid$/;
const absolute = name => new URL(name, SCOPE).href;
const home = absolute("./");
const shellKeys = new Set(REL_ASSETS.map(absolute));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(REL_ASSETS.map(name => new Request(absolute(name), { cache: "reload" })));
    await self.skipWaiting();
  })());
});

async function cacheFirst(request, cache) {
  const hit = await cache.match(request);
  if (hit) return { response: hit, cached: true };
  const response = await fetch(request);
  let cached = false;
  if (response.status === 200 && response.type !== "opaque" && !response.redirected &&
      !response.headers.get("Content-Type")?.includes("text/html")) {
    try {
      await cache.put(request, response.clone());
      cached = true;
    } catch { /* A failed write must not prevent on-demand playback. */ }
  }
  return { response, cached };
}

let warming;
async function warmMedia() {
  const shell = await caches.open(SHELL_CACHE);
  const cache = await caches.open(MEDIA_CACHE);
  const manifest = await shell.match(absolute(MANIFEST));
  if (!manifest) return;
  const rows = await manifest.json();
  if (!Array.isArray(rows) || rows.length === 0) return;
  const marker = new Request(absolute(`./.warm-${MEDIA_CACHE}`));
  const signature = JSON.stringify([rows, DEMO_ASSETS]);
  const previous = await cache.match(marker);
  if (previous && await previous.text() === signature) return;

  const paths = rows.map(row => row?.url);
  if (paths.some(name => typeof name !== "string" || !AUDIO_PATH.test(name)) ||
      new Set(paths).size !== paths.length) return;
  paths.push(...DEMO_ASSETS);
  let cursor = 0;
  let complete = true;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (cursor < paths.length) {
      const request = new Request(absolute(paths[cursor++]));
      // Retry missing media on a later online page load, without blocking activation.
      try {
        const { cached } = await cacheFirst(request, cache);
        if (!cached) complete = false;
      } catch { complete = false; }
    }
  }));
  if (complete) await cache.put(marker, new Response(signature));
}

function ensureWarm() {
  warming ??= warmMedia().catch(() => {}).finally(() => { warming = undefined; });
  return warming;
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, MEDIA_CACHE]);
    const old = (await caches.keys()).filter(name => OLD_CACHE.test(name) && !keep.has(name));
    await Promise.all(old.map(name => caches.delete(name)));
    await self.clients.claim();
    await ensureWarm();
  })());
});

async function networkFirst(request, key) {
  const cache = await caches.open(SHELL_CACHE);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(request, { cache: "no-cache", signal: controller.signal });
    clearTimeout(timeout);
    if (response.ok && !response.redirected && response.type !== "opaque" &&
        (key === home || !response.headers.get("Content-Type")?.includes("text/html"))) {
      await cache.put(key, response.clone()).catch(() => {});
      return response;
    }
    return await cache.match(key) ?? response;
  } catch {
    return await cache.match(key) ?? Response.error();
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== SCOPE.origin ||
      !url.pathname.startsWith(SCOPE.pathname)) return;
  const relative = url.pathname.slice(SCOPE.pathname.length);
  if (AUDIO_PATH.test(relative) || MIDI_PATH.test(relative)) {
    if (!request.headers.has("range")) {
      event.respondWith(caches.open(MEDIA_CACHE).then(cache => cacheFirst(request, cache))
        .then(({ response }) => response));
    }
    return;
  }
  if (request.mode === "navigate" && (relative === "" || relative === "index.html")) {
    event.respondWith(networkFirst(request, home));
    return;
  }
  if (shellKeys.has(url.href)) {
    const response = networkFirst(request, url.href);
    if (relative === MANIFEST) event.waitUntil(response.then(() => ensureWarm()));
    event.respondWith(response);
  }
});
