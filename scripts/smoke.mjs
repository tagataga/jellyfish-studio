import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, firefox, webkit, devices } from "playwright";

const { values: options } = parseArgs({
  options: {
    browser: { type: "string", default: "chromium" },
    device: { type: "string" },
    url: { type: "string" },
    screens: { type: "string" },
  },
});
const browsers = { chromium, firefox, webkit };
assert(Object.hasOwn(browsers, options.browser), "使用 --browser chromium|firefox|webkit");
assert(!options.device || options.device === "iphone", "使用 --device iphone");
const browserType = options.device ? webkit : browsers[options.browser];
const launchOptions = { timeout: 15000 };
const webRoot = fileURLToPath(new URL("../web", import.meta.url));
const demoFile = path.join(webRoot, "assets/demos/ravel_pavane.mid");
const mimeTypes = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".mid": "audio/midi",
  ".mp3": "audio/mpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};
let staticReadError;

async function serve(request, response) {
  const { pathname } = new URL(request.url, "http://localhost");
  const file = path.resolve(webRoot, "." + decodeURIComponent(pathname === "/" ? "/index.html" : pathname));
  if (!file.startsWith(webRoot + path.sep)) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": mimeTypes[path.extname(file)] ?? "application/octet-stream" });
    response.end(body);
  } catch (error) {
    staticReadError ??= error;
    const status = error.code === "ENOENT" ? 404 : 500;
    response.writeHead(status).end(status === 404 ? "Not found" : "File read failed");
  }
}

const results = [];
async function check(id, run) {
  try {
    await run();
    results.push({ id, result: "PASS", details: "" });
  } catch (error) {
    results.push({ id, result: "FAIL", details: error.message });
  }
}

async function makePdf(browser) {
  const pdfBrowser = browserType === chromium ? browser : await chromium.launch(launchOptions);
  try {
    const fixture = await pdfBrowser.newPage();
    try {
      await fixture.setContent('<h1>Page 1</h1><h1 style="break-before: page">Page 2</h1>');
      return await fixture.pdf();
    } finally {
      await fixture.close();
    }
  } finally {
    if (pdfBrowser !== browser) await pdfBrowser.close();
  }
}

const desktop = { width: 1280, height: 800 };
const portrait = { width: 390, height: 844 };
const landscape = { width: 915, height: 412 };
let server;
let browser;
try {
  let url = options.url;
  if (!url) {
    server = createServer(serve);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    url = `http://127.0.0.1:${server.address().port}/`;
  }
  browser = await browserType.launch(launchOptions);
  const page = await browser.newPage(options.device ? devices["iPhone 13"] : { viewport: desktop });
  const hasWebAudio = await page.evaluate(() =>
    Boolean(window.AudioContext || window.webkitAudioContext) && Boolean(window.AudioScheduledSourceNode)
  );
  assert(hasWebAudio, `${browserType.name()} 当前环境缺少 AudioContext 或 AudioScheduledSourceNode`);
  const problems = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.includes("/api/")) problems.push(request.url());
  });
  await page.addInitScript(() => {
    window.audioStarts = 0;
    window.silentEntryFrames = [];
    // 采样节点重写了 start()，振荡器则继承基类的 start()。
    for (const prototype of [AudioBufferSourceNode.prototype, AudioScheduledSourceNode.prototype]) {
      const start = prototype.start;
      prototype.start = function (...args) {
        const result = start.apply(this, args);
        if (this.buffer?.length === 1) {
          window.silentEntryFrames.push(this.buffer.getChannelData(0)[0]);
        }
        window.audioStarts += 1;
        return result;
      };
    }
  });
  page.setDefaultTimeout(8000);
  await page.goto(url);

  await check("audio.bufferSourceStart", async () => {
    const starts = await page.evaluate(() => {
      const context = new OfflineAudioContext(1, 128, 44100);
      const source = context.createBufferSource();
      source.buffer = context.createBuffer(1, 128, 44100);
      const before = window.audioStarts;
      source.start();
      return window.audioStarts - before;
    });
    assert.equal(starts, 1, "采样节点启动应计数一次");
  });

  const click = (selector) => page.locator(selector).click();
  const countStarts = () => page.evaluate(() => window.audioStarts);
  const expectSound = (before) => page.waitForFunction((n) => window.audioStarts > n, before, { timeout: 8000 });
  const key = (midi) => page.locator(`.piano-key[data-midi="${midi}"]`);
  const active = (midi, value) => key(midi).and(page.locator(`[data-active="${value}"]`)).waitFor({ state: "attached" });

  async function pointer(target, type, x = 0.5, y = 0.8) {
    const box = await target.boundingBox();
    assert(box, "指针目标不可见");
    await target.dispatchEvent(type, {
      pointerType: "touch",
      pointerId: 11,
      isPrimary: true,
      bubbles: true,
      cancelable: true,
      clientX: box.x + box.width * x,
      clientY: box.y + box.height * y,
    });
  }

  async function checkKeyboard(mode) {
    await click(`[data-dock-kb-mode="${mode}"]`);
    await key(60).scrollIntoViewIfNeeded();
    assert.equal(await page.locator(".piano-key").count(), 88);
    const before = await countStarts();
    await pointer(key(60), "pointerdown");
    await expectSound(before);
    await active(60, "1");
    await pointer(key(60), "pointerup");
    await active(60, "0");
  }

  async function checkPedal(pedal, lock) {
    const readout = page.locator("#dock-pedal-readout");
    const down = readout.and(page.locator(".is-pedal-down"));
    await pointer(page.locator(pedal), "pointerdown");
    await down.waitFor({ state: "attached" });
    await pointer(page.locator(pedal), "pointerup");
    await down.waitFor({ state: "detached" });
    await click(lock);
    await page.locator(`${lock}.is-active`).waitFor();
    await down.waitFor({ state: "attached" });
    await click(lock);
    await down.waitFor({ state: "detached" });
  }

  await check("audio.entry", async () => {
    const entry = page.locator("#audio-entry");
    await entry.waitFor({ state: "visible" });
    assert.match(await entry.textContent(), /静音开关/);
    await entry.getByRole("button", { name: "轻触进入演奏台" }).click();
    await entry.waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.silentEntryFrames), [0]);
  });
  await check("S1.single", () => checkKeyboard("zoom"));
  await check("S1.dual", () => checkKeyboard("dual88"));
  await check("S1.splitGlissVelocity", async () => {
    await pointer(key(60), "pointerdown", 0.95);
    await active(60, "1");
    await active(62, "1");
    await pointer(key(64), "pointermove");
    await active(60, "0");
    await active(62, "0");
    await active(64, "1");
    await pointer(key(64), "pointerup");
    await active(64, "0");
    const readVelocity = async (y) => {
      await pointer(key(60), "pointerdown", 0.5, y);
      await active(60, "1");
      const readout = await page.locator("#dock-note-readout").textContent();
      await pointer(key(60), "pointerup");
      await active(60, "0");
      return Number(readout.match(/\d+$/)[0]);
    };
    assert((await readVelocity(0.9)) > (await readVelocity(0.3)), "键尾力度应大于键顶力度");
  });
  await check("T7.modeSwitchAndGeometry", async () => {
    const variables = ["--white-key-w", "--key-h", "--black-h", "--zone-mf-y", "--zone-ff-y"];
    for (const [from, to] of [["dual88", "zoom"], ["zoom", "dual88"]]) {
      await click(`[data-dock-kb-mode="${from}"]`);
      await key(60).scrollIntoViewIfNeeded();
      await page.waitForFunction((vars) => Array.from(document.querySelectorAll(".piano-track"))
        .every((track) => vars.every((name) => track.style.getPropertyValue(name).trim())), variables);
      await pointer(key(60), "pointerdown");
      await active(60, "1");
      await click(`[data-dock-kb-mode="${to}"]`);
      await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));
      assert.equal(await page.locator('.piano-key > .piano-key__cap').count(), 88);
      assert.equal(await page.locator('.piano-key[tabindex="-1"]').count(), 88);
    }
  });


  await check("T7.pointerReuseAndPedalOwners", async () => {
    await click('[data-dock-kb-mode="dual88"]');
    await pointer(key(60), "pointerdown");
    await active(60, "1");
    await pointer(key(64), "pointerdown");
    await active(60, "0");
    await active(64, "1");
    await pointer(key(64), "pointercancel");
    await active(64, "0");

    const pedal = page.locator(".dual-ped-btn");
    const box = await pedal.boundingBox();
    const emit = (type, id, height) => pedal.dispatchEvent(type, {
      pointerId: id, pointerType: "touch", bubbles: true, cancelable: true,
      clientX: box.x + box.width * 0.5, clientY: box.y + box.height * height,
    });
    const atDepth = (depth) => page.waitForFunction((expected) =>
      Math.abs(Number(document.querySelector(".dual-ped-btn").style.getPropertyValue("--pedal-depth")) - expected) < 0.02,
    depth);
    await emit("pointerdown", 12, 0.75);
    await emit("pointermove", 12, 0.25);
    await atDepth(0.5);
    await emit("pointerdown", 13, 0.75);
    await atDepth(1);
    await emit("pointercancel", 13, 0.75);
    await atDepth(0.5);
    await emit("pointerup", 12, 0.25);
    await atDepth(0);
  });


  await check("S2.inline", () => checkPedal(".dual-ped-btn", ".dual-ped-lock"));
  await check("S2.floating", async () => {
    await click('[data-dock-kb-mode="zoom"]');
    await checkPedal("#stage-sustain-btn", "#stage-sustain-lock");
  });
  await check("S3.demo", async () => {
    const before = await countStarts();
    await click("#stage-jukebox-btn");
    await page.locator("[data-demo-key]").first().click();
    await expectSound(before);
    await click("#dock-stop-demo");
    await page.locator("#dock-stop-demo").waitFor({ state: "hidden" });
  });
  await check("S4.localMidi", async () => {
    const before = await countStarts();
    await click("#stage-jukebox-btn");
    await page.locator("#stage-midi-file-input").setInputFiles(demoFile);
    await expectSound(before);
    await click("#dock-stop-demo");
    await page.locator("#dock-stop-demo").waitFor({ state: "hidden" });
  });
  await check("S5.localPdf", async () => {
    const buffer = await makePdf(browser);
    await click("#stage-score-toggle");
    try {
      await page.locator("#stage-score-file-input").setInputFiles({
        name: "Local <b>score.pdf",
        mimeType: "application/pdf",
        buffer,
      });
      const showPage = (pattern) => page.locator("#stage-pdf-page-readout").filter({ hasText: pattern }).waitFor();
      await click('[data-spread="1"]');
      await showPage(/^P\.1\s*\/\s*2$/);
      assert.equal(await page.locator("#stage-score-select option:checked").textContent(), "Local <b>score");
      await page.locator("#stage-page-slot-2").waitFor({ state: "hidden" });
      await click("#stage-pdf-next");
      await showPage(/^P\.2\s*\/\s*2$/);
      await click("#stage-pdf-prev");
      await showPage(/^P\.1\s*\/\s*2$/);
      await click('[data-spread="2"]');
      await showPage(/^P\.1–2\s*\/\s*2$/);
      await page.locator("#stage-page-slot-2").waitFor();
      await click("#stage-pdf-zoom-in");
      await page.locator("#stage-score-canvas-pair.is-zoomed").waitFor();
      await click("#stage-pdf-zoom-reset");
      await page.locator("#stage-score-canvas-pair:not(.is-zoomed)").waitFor();
    } finally {
      await click("#stage-score-close");
    }
  });
  await check("S6.staffReplay", async () => {
    await page.locator("#stage-staff-mount svg").first().waitFor();
    const before = await countStarts();
    await click("#stage-replay-btn");
    await expectSound(before);
    await page.locator("#stage-replay-btn:not(.is-active)").waitFor();
  });
  await check("S6.exportMidi", async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), click("#stage-export-midi")]);
    assert.match(download.suggestedFilename(), /\.mid$/);
    assert.equal(await download.failure(), null);
  });
  await check("S6.exportPdf", async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), click("#stage-export-pdf")]);
    assert.match(download.suggestedFilename(), /\.pdf$/);
    assert.equal(await download.failure(), null);
  });
  await check("S7.tuningSpace", async () => {
    for (const text of ["442 Hz", "440 Hz"]) {
      await click("#stage-tuning-btn");
      assert.equal(await page.locator("#stage-tuning-btn").textContent(), text);
    }
    for (const text of ["Hall", "Dry", "Salon"]) {
      await click("#stage-space-btn");
      assert.equal(await page.locator("#stage-space-btn").textContent(), text);
    }
  });

  const nextPaint = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  async function playHeldDemoNote() {
    await click("#stage-jukebox-btn");
    await click('[data-demo-key="bach_bwv846"]');
    await active(60, "1");
  }

  await check("T6.sharedKey", async () => {
    // One C4 with CC64 down for five seconds, through the regular repertoire player.
    const fixture = Buffer.from(
      "4d546864000000060000000100604d54726b00000011" +
      "00b0407f00903c648740803c0000ff2f00", "hex"
    );
    await page.route("**/assets/demos/bach_bwv846.mid", (route) =>
      route.fulfill({ contentType: "audio/midi", body: fixture }));
    await key(60).scrollIntoViewIfNeeded();
    for (const demoFirst of [true, false]) {
      await playHeldDemoNote();
      await pointer(key(60), "pointerdown");
      if (demoFirst) await click("#dock-stop-demo");
      else await pointer(key(60), "pointerup");
      await nextPaint();
      assert.equal(await key(60).getAttribute("data-active"), "1", "remaining owner keeps C4 lit");
      if (demoFirst) await pointer(key(60), "pointerup");
      else await click("#dock-stop-demo");
      await active(60, "0");
    }
  });

  await check("T6.pedalLock", async () => {
    const lock = "#stage-sustain-lock";
    const assertLocked = async () => {
      await nextPaint();
      assert(await page.locator(lock).evaluate((el) => el.classList.contains("is-active")));
      assert(await page.locator("#dock-pedal-readout").evaluate((el) => el.classList.contains("is-pedal-down")));
    };
    await click(lock);
    await playHeldDemoNote();
    await click("#dock-stop-demo");
    await assertLocked();
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await assertLocked();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await assertLocked();
    await click(lock);
    await page.locator("#dock-pedal-readout.is-pedal-down").waitFor({ state: "detached" });
  });

  async function checkLayout(viewport, screenshot) {
    await page.setViewportSize(viewport);
    await key(60).scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const selector of [".stage-canvas", "#piano-dock"]) {
      const box = await page.locator(selector).boundingBox();
      assert(box && box.height > 0 && box.width > 0, `${selector} 尺寸为零`);
      assert(box.x >= -1 && box.y >= -1 && box.x + box.width <= viewport.width + 1 &&
        box.y + box.height <= viewport.height + 1, `${selector} 超出视口：${JSON.stringify(box)}`);
    }
    assert(await key(60).evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), "C4 琴键中心被遮挡");
    if (options.screens && screenshot) {
      await mkdir(options.screens, { recursive: true });
      await page.screenshot({ path: path.join(options.screens, screenshot) });
    }
  }

  await check("S8.desktop", () => checkLayout(desktop, "1280x800.png"));
  await check("S8.portrait", () => checkLayout(portrait));
  await check("S8.landscape", () => checkLayout(landscape, "915x412.png"));
  await check("T8.transport", async () => {
    const fixture = Buffer.from(
      "4d546864000000060000000100604d54726b00000019" +
      "00903c648740803c0000904078874080400000ff2f00", "hex"
    );
    // Two long held notes leave ample time to inspect cancellation.
    const trackLength = fixture.length - 22;
    fixture.writeUInt32BE(trackLength, 18);
    await click("#stage-jukebox-btn");
    await page.locator("#stage-midi-file-input").setInputFiles({
      name: "transport.mid", mimeType: "audio/midi", buffer: fixture,
    });
    const sounding = page.locator('.piano-key[data-midi="60"][data-active="1"]').first();
    await sounding.waitFor({ state: "attached" });
    await click("#stage-jukebox-btn");
    const seek = async (value) => page.locator("#stage-transport-seek").evaluate((el, ms) => {
      el.value = String(ms);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
    // Start from a visibly held key, then seek during active playback.
    await seek(1000);
    await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));
    assert.equal(await page.locator("#stage-transport-pause").textContent(), "\u6682\u505c");
    await seek(0);
    await sounding.waitFor({ state: "attached" });
    await click("#stage-transport-pause");
    await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));
    await seek(0);
    await click("#stage-transport-pause");
    await sounding.waitFor({ state: "attached" });
    // Exercise the app's actual visibility handler with synthetic background/foreground.
    const visibility = hidden => page.evaluate(value => {
      if (value) Object.defineProperty(document, "hidden", {value:true, configurable:true});
      else delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    try {
      await visibility(true);
      await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));
      assert.equal(await page.locator("#stage-transport-pause").textContent(), "\u7ee7\u7eed");
      const hiddenStarts = await countStarts();
      await page.waitForTimeout(160);
      assert.equal(await countStarts(), hiddenStarts, "background must not schedule more sounds");
    } finally {
      await visibility(false);
    }
    assert.equal(await page.locator("#stage-transport-pause").textContent(), "\u7ee7\u7eed");
    await seek(0);
    const beforeResume = await countStarts();
    await click("#stage-transport-pause");
    await expectSound(beforeResume);
    await sounding.waitFor({ state: "attached" });
    await page.locator("#stage-transport-tempo").selectOption("1.5");
    await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));
    await click("#stage-jukebox-close");
    await click("#dock-stop-demo");
    await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));

    await click("#stage-replay-btn");
    await click("#stage-jukebox-btn");
    await page.locator("[data-demo-key]").first().click();
    assert.equal(await page.locator("#stage-replay-btn").textContent(), "▶");
    await click("#dock-stop-demo");
    await page.waitForFunction(() => !document.querySelector('.piano-key[data-active="1"]'));
  });
  await check("T10.prefsMigration", async () => {
    const isolated = await browser.newPage({ viewport: desktop });
    try {
      const uiErrors = [];
      isolated.on("pageerror", error => uiErrors.push(error.message));
      await isolated.addInitScript(() => {
        if (sessionStorage.getItem("t10-seeded")) return;
        sessionStorage.setItem("t10-seeded", "true");
        localStorage.setItem("jellyfish_keyboard_zoom_v1", ".38");
        localStorage.setItem("jellyfish_keyboard_mode_v1", "dual88");
        localStorage.setItem("jellyfish_audio_profile_v1", "grand_warm");
      });
      const enter = async () => {
        await isolated.locator("#audio-enter").click();
        await isolated.locator("#audio-entry").waitFor({ state: "hidden" });
      };
      const stored = () => isolated.evaluate(() => ({
        prefs: JSON.parse(localStorage.getItem("jf_prefs_v1")),
        legacy: ["jellyfish_keyboard_zoom_v1", "jellyfish_keyboard_mode_v1", "jellyfish_audio_profile_v1"]
          .map(key => localStorage.getItem(key)),
      }));
      await isolated.goto(url);
      await enter();
      assert.deepEqual((await stored()).legacy,[null, null, null]);
      const first = (await stored()).prefs;
      assert.deepEqual([first.mode,first.zoom,first.profile],["dual88",.38,"grand_warm"]);
      await isolated.locator('[data-dock-kb-mode="zoom"]').click();
      await isolated.locator("#dock-zoom-slider").evaluate(el => {
        el.value = "62"; el.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await isolated.locator("#dock-audio-profile").selectOption("bright_concert");
      await isolated.locator("#dock-volume").evaluate(el => {
        el.value = ".54"; el.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await isolated.locator("#dock-keyhints-toggle").check();
      await isolated.locator("#stage-tuning-btn").click();
      await isolated.locator("#stage-space-btn").click();
      await isolated.locator("#open-settings-btn").click();
      const setting = key => isolated.locator('#settings-dialog [data-pref="' + key + '"]');
      await setting("velocityHints").check();
      await setting("glissando").uncheck();
      await setting("splitKey").uncheck();
      await setting("gestureLock").uncheck();
      await setting("leverVelocity").uncheck();
      await isolated.locator("#settings-dialog [data-close-dialog]").click();
      const expected = {profile:"bright_concert",volume:.54,zoom:.62,mode:"zoom",keyHints:true,
        tuning:442,space:"hall",velocityHints:true,glissando:false,splitKey:false,gestureLock:false,leverVelocity:false};
      assert.deepEqual((await stored()).prefs,expected);
      await isolated.reload();
      await enter();
      assert.deepEqual(await stored(),{prefs:expected,legacy:[null,null,null]});
      assert.equal(await isolated.locator("#dock-zoom-slider").inputValue(),"62");
      assert.equal(await isolated.locator("#dock-audio-profile").inputValue(),"bright_concert");
      assert.equal(await isolated.locator("#dock-volume").inputValue(),"0.54");
      assert.equal(await isolated.locator("#dock-keyhints-toggle").isChecked(),true);
      assert.equal(await isolated.locator("#stage-tuning-btn").textContent(),"442 Hz");
      assert.equal(await isolated.locator("#stage-space-btn").textContent(),"Hall");
      assert.equal(await isolated.locator("#stage-gliss-btn").getAttribute("aria-pressed"),"false");
      assert.equal(await isolated.locator("#stage-splitkey-btn").getAttribute("aria-pressed"),"false");
      assert.equal(await isolated.locator("#stage-gesture-lock").getAttribute("aria-pressed"),"false");
      await isolated.locator("#stage-lever-btn").click();
      await isolated.locator("#stage-velocity-hints").waitFor({ state: "visible" });
      await isolated.locator("#open-settings-btn").click();
      assert.equal(await setting("leverVelocity").isChecked(),true);
      assert.equal(await setting("velocityHints").isChecked(),true);
      assert.match(await isolated.locator("#settings-dialog").textContent(),/Apache-2\.0.*MIT/s);
      assert.deepEqual(uiErrors,[]);
    } finally {
      await isolated.close();
    }
  });
  await check("T11.offlineReload", async () => {
    const fresh = await browser.newContext(options.device ? devices["iPhone 13"] : { viewport: desktop });
    try {
      const tab = await fresh.newPage();
      const warmup = new URL("./__pwa-smoke-probe", url).href;
      await fresh.route(warmup, route => route.fulfill({ contentType: "text/html", body: "<title>PWA cache isolation probe</title>" }));
      await tab.goto(warmup);
      await tab.evaluate(async () => {
        await caches.open("jf-shell-obsolete-smoke");
        await caches.open("unrelated-app-smoke");
      });
      // Firefox routing hooks can bypass Service Worker navigation while offline.
      await fresh.unroute(warmup);
      await tab.addInitScript(() => {
        window.offlineSampleStarts = 0;
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          if (this.buffer) window.offlineSampleStarts += 1;
          return start.apply(this, args);
        };
      });
      await tab.goto(url);
      await tab.locator("#audio-enter").click();
      await tab.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 20000 });
      const media = await tab.evaluate(async () =>
        (await (await fetch("assets/samples/v2-iowa-8086/manifest.json")).json()).map(row => row.url));
      assert.equal(media.length > 100, true, "expected complete sample manifest");
      await tab.waitForFunction(async paths => {
        const cache = await caches.open("jf-samples-v2-iowa-8086");
        const cached = new Set((await cache.keys()).map(req => req.url));
        return paths.every(path => cached.has(new URL(path, location.href).href));
      }, media, { timeout: 30000, polling: 250 });
      const keys = await tab.evaluate(() => caches.keys());
      assert(keys.includes("unrelated-app-smoke"), "activation removed an unrelated cache");
      assert(!keys.includes("jf-shell-obsolete-smoke"), "activation kept an obsolete Jellyfish shell");

      await fresh.setOffline(true);
      await tab.reload();
      await tab.locator("#audio-enter").click();
      await tab.locator("#toast-host").getByText(/施坦威采样就绪/).waitFor({timeout:15000});
      const before = await tab.evaluate(() => window.offlineSampleStarts);
      const key = tab.locator('.piano-key[data-midi="60"]');
      await key.scrollIntoViewIfNeeded();
      const box = await key.boundingBox();
      assert(box, "offline C4 not rendered");
      await key.dispatchEvent("pointerdown",{pointerType:"touch",pointerId:14,isPrimary:true,bubbles:true,
        cancelable:true,clientX:box.x+box.width*.5,clientY:box.y+box.height*.8});
      await tab.waitForFunction(n => window.offlineSampleStarts > n,before);
      await key.dispatchEvent("pointerup",{pointerType:"touch",pointerId:14,bubbles:true});
    } finally {
      await fresh.close();
    }
  });
  await check("S9.consoleNetwork", async () => {
    await page.waitForLoadState("networkidle", { timeout: 8000 });
    const details = problems.slice(0, 10);
    if (problems.length > details.length) details.push(`另有 ${problems.length - details.length} 条错误`);
    if (staticReadError) details.push(staticReadError.message);
    assert(problems.length === 0, details.join("\n"));
  });
} catch (error) {
  results.push({ id: "setup", result: "FAIL", details: error.message });
} finally {
  await browser?.close();
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
}

console.table(results.map(({ id, result }) => ({ id, result })));
for (const { id, result, details } of results) {
  if (result === "FAIL") console.error(`${id}: ${details}`);
}
if (results.some(({ result }) => result === "FAIL")) process.exitCode = 1;
