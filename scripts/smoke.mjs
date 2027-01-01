import { DEMO_PERFORMANCES } from "../web/js/core/demo-repertoire.js";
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
  const page = await browser.newPage(options.device
    ? { ...devices["iPhone 13"], locale: "zh-CN" }
    : { viewport: desktop, hasTouch: true, locale: "zh-CN" });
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
  const nextPaint = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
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
  await check("S1.leftBlackWhiteNotation", async () => {
    await click("#stage-clear-history");
    await pointer(key(61), "pointerdown", 0.99, 0.5);
    await active(61, "1");
    await active(62, "1");
    const heads = page.locator(".staff-event--active .staff-notehead");
    await heads.nth(1).waitFor();
    const [a, b] = await heads.evaluateAll(nodes => nodes.map(n => {
      const { x, y, width } = n.getBBox();
      return { x, y, width };
    }));
    assert.ok(Math.abs(a.x - b.x) >= a.width);
    assert.equal(Math.abs(a.y - b.y), 7.5);
    assert.equal(await page.locator(".staff-accidental--note").textContent(), "♯");
    await pointer(key(61), "pointerup");
    await active(61, "0");
    await active(62, "0");
  });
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
  await check("S2.captureTransfer", async () => {
    const lost = target => target.dispatchEvent("lostpointercapture", {
      pointerType: "touch", pointerId: 11, bubbles: true,
    });
    const pedal = page.locator("#stage-sustain-btn");
    const pedalDown = page.locator("#dock-pedal-readout.is-pedal-down");
    for (const [target, captureOwner, child, engaged] of [
      [key(60), page.locator(".piano-single-shell"), key(60), key(60).and(page.locator('[data-active="1"]'))],
      [pedal, pedal, pedal.locator(".ped-glyph"), pedalDown],
    ]) {
      await target.scrollIntoViewIfNeeded();
      await pointer(target, "pointerdown");
      try {
        await engaged.waitFor({ state: "attached" });
        await lost(child);
        await nextPaint();
        await nextPaint();
        assert.equal(await engaged.count(), 1, "A child losing capture must not release the instrument pointer");
        await lost(captureOwner);
        await engaged.waitFor({ state: "detached" });
      } finally {
        await pointer(target, "pointerup");
      }
    }
  });
  await check("S3.demo", async () => {
    const before = await countStarts();
    await click("#stage-jukebox-btn");
    await page.locator("[data-demo-key]").first().click();
    await expectSound(before);
    assert.equal(await page.locator("#toast-host .toast").filter({ hasText: "正在示范演奏：" }).count(), 1);
    await click("#dock-stop-demo");
    await page.locator("#dock-stop-demo").waitFor({ state: "hidden" });
  });
  await check("S3.similar", async () => {
    const panel = page.locator(".jukebox-similar");
    const rows = panel.locator(".jukebox-sim-row");
    const items = page.locator(".jukebox-item");
    await click("#stage-jukebox-btn");
    try {
      assert.equal(await items.count(), 13);
      const before = await countStarts();
      await click('[data-similar-toggle="ravel_pavane"]');
      assert.equal(await rows.count(), 4);
      await click("[data-similar-more]");
      assert.equal(await rows.count(), 8);
      await click('[data-similar-pivot="ravel_barque"]');
      assert.equal(await rows.count(), 4);
      assert.match(await panel.locator("h4").textContent(), /海上孤舟/);
      await click(".jukebox-back");
      assert.equal(await rows.count(), 8);
      assert.match(await panel.locator("h4").textContent(), /帕凡舞曲/);
      await click('[data-similar-toggle="bach_bwv846"]');
      assert.equal(await panel.count(), 1);
      assert.equal(await page.locator('[data-similar-toggle="ravel_pavane"]').getAttribute("aria-expanded"), "false");
      await click('.jukebox-filter[data-filter="baroque"]');
      assert.equal(await items.count(), 3);
      assert.equal(await panel.count(), 0);
      await click('.jukebox-filter[data-filter="all"]');
      assert.equal(await items.count(), 12);
      await click('[data-similar-toggle="ravel_pavane"]');
      assert.equal(await countStarts(), before);
      await click('.jukebox-sim-play[data-demo-key="ravel_barque"]');
      await page.locator("#stage-jukebox-dialog").waitFor({ state: "hidden" });
      await expectSound(before);
      assert.equal(await page.locator("#toast-host .toast").filter({ hasText: "海上孤舟" }).count(), 1);
      await items.first().waitFor({ state: "detached" });
      await click("#stage-jukebox-btn");
      assert.equal(await items.count(), 13);
      await click('[data-similar-toggle="ravel_pavane"]');
      await click('.jukebox-sim-play.is-playing[data-demo-key="ravel_barque"]');
      await page.locator("#dock-stop-demo").waitFor({ state: "hidden" });
      assert.equal(await rows.count(), 4);
    } finally {
      if (await page.locator("#stage-jukebox-dialog").isVisible()) await click("#stage-jukebox-close");
      if (await page.locator("#dock-stop-demo").isVisible()) await click("#dock-stop-demo");
    }
  });
  await check("S3.repertoirePack", async () => {
    const midiB64 = (await readFile(demoFile)).toString("base64");
    const packPayload = JSON.stringify({
      format: "jellyfish-repertoire-pack",
      version: 1,
      packId: "smoke_family",
      packName: "私藏 <b>包",
      tracks: [
        {
          key: "song_a",
          name: "私藏曲 A",
          composer: "Family",
          composerId: "smoke_family_c",
          styleLabel: "私藏包",
          form: "character",
          moods: ["诗意", "温柔"],
          midiBase64: midiB64,
        },
        {
          key: "song_b",
          name: "私藏曲 B",
          composer: "Family",
          composerId: "smoke_family_c",
          styleLabel: "私藏包",
          form: "character",
          moods: ["温柔", "追忆"],
          midiBase64: midiB64,
        },
      ],
    });
    await click("#stage-jukebox-btn");
    try {
      const before = await countStarts();
      await page.locator("#stage-pack-import-input").setInputFiles({
        name: "smoke_family.jfpack.json",
        mimeType: "application/json",
        buffer: Buffer.from(packPayload, "utf8"),
      });
      const packFilter = page.locator('.jukebox-filter[data-filter="pack:smoke_family"]');
      await packFilter.waitFor();
      assert.equal(await packFilter.textContent(), "私藏 <b>包");
      assert.equal(await packFilter.getAttribute("aria-pressed"), "true");
      assert.equal(await page.locator(".jukebox-item").count(), 2);
      await click('[data-similar-toggle="pack:smoke_family:song_a"]');
      assert.equal(await page.locator(".jukebox-sim-play").first().getAttribute("data-demo-key"), "pack:smoke_family:song_b");
      await click('.jukebox-item[data-demo-key="pack:smoke_family:song_a"]');
      await page.locator("#stage-jukebox-dialog").waitFor({ state: "hidden" });
      await expectSound(before);
      await click("#dock-stop-demo");
      await page.locator("#dock-stop-demo").waitFor({ state: "hidden" });
      await click("#stage-jukebox-btn");
      await packFilter.waitFor();
      await click('.jukebox-filter[data-filter="pack:smoke_family"]');
      await click('[data-pack-remove="smoke_family"]');
      await packFilter.waitFor({ state: "detached" });
      assert.equal(await page.locator(".jukebox-item").count(), 13);
    } finally {
      if (await page.locator("#stage-jukebox-dialog").isVisible()) await click("#stage-jukebox-close");
      if (await page.locator("#dock-stop-demo").isVisible()) await click("#dock-stop-demo");
    }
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
  await check("S6.staffBoundsAndRhythm", async () => {
    const result = await page.evaluate(async () => {
      const { renderStaffSvg } = await import("./js/ui/staff-svg.js");
      const { transcribe } = await import("./js/core/notation.js");
      const mount = document.createElement("div");
      mount.className = "stage-staff-mount";
      document.body.append(mount);
      const options = { bpm: 120, key: "C", meter: "4/4" };
      const all = Array.from({ length: 88 }, (_, i) => i + 21);
      const errors = [];
      try {
        for (const keys of [...all.map(n => [n]), [21,108], [72,108], [60,61,62], all]) {
          const score = transcribe([{ t: 0, notes: keys.map(midi => ({ midi, end: 125 })) }], options);
          score.events[0].state = "active";
          renderStaffSvg(mount, { ...score, clef: "grand" });
          const svg = mount.firstChild;
          const v = svg.viewBox.baseVal;
          const b = svg.getBBox();
          if (b.y <= v.y || b.y + b.height >= v.y + v.height || b.x <= v.x || b.x + b.width >= v.width ||
              svg.querySelectorAll(".staff-notehead").length !== keys.length) errors.push(keys);
        }
        const phrase = [96, 97, 108].map((midi, i) =>
          ({ t: 500 * i, notes: [{ midi, end: 500 * i + (i === 2 ? 1500 : 500) }] }));
        renderStaffSvg(mount, { ...transcribe(phrase, options), clef: "grand" });
        return { errors, labels: [...mount.querySelectorAll(".staff-ottava")].map(el => el.textContent),
          tied: !!mount.querySelector(".staff-tie"), hollow: !!mount.querySelector(".staff-hollow") };
      } finally {
        mount.remove();
      }
    });
    assert.deepEqual(result, { errors: [], labels: ["8va", "15ma"], tied: true, hollow: true });
  });
  await check("S6.metronomeLevels", async () => {
    const [silent, weak, secondary, strong] = await page.evaluate(async () => {
      const { BeatClock } = await import("./js/core/metronome.js");
      const ctx = new OfflineAudioContext(1, 4 * 4410, 44100);
      for (const [i, accent] of [2, 0, 1, 2].entries()) {
        const clock = new BeatClock(ctx, ctx.destination, () => {});
        clock.configure({ bpm: 120, meter: "4/4", volume: i ? 100 : 0 });
        clock.click(i / 10, accent);
      }
      const samples = (await ctx.startRendering()).getChannelData(0);
      return [0, 1, 2, 3].map(i => Math.max(...samples.slice(i * 4410, (i + 1) * 4410)));
    });
    assert.equal(silent, 0);
    assert.ok(weak > 0 && weak < secondary && secondary < strong && strong < 1);
  });
  await check("S6.metronomeIsolation", async () => {
    await click("#stage-clear-history");
    await page.locator(".staff-notehead").first().waitFor({ state: "detached" });
    await click("#stage-metronome");
    const dialog = page.locator(".metro-dialog");
    try {
      await page.fill("#metro-bpm", "96");
      await page.fill("#metro-meter", "5/7");
      assert.equal(await page.locator("#metro-meter:invalid").count(), 1);
      await page.fill("#metro-meter", "2+2+3/8");
      await page.selectOption("#metro-key", "Bb");
      await page.locator("#metro-volume").press("Home");
      assert.equal(await dialog.locator("output").textContent(), "0%");
      const before = await countStarts();
      await click("#metro-toggle");
      await expectSound(before);
      await page.locator("#stage-metronome[data-beat]").waitFor({ state: "attached" });
      assert.equal(await page.locator("#stage-export-midi").isDisabled(), true);
      assert.equal(await page.locator("#stage-export-pdf").isDisabled(), true);
      assert.equal(await page.locator(".staff-notehead").count(), 0);
      assert.equal(await page.locator(".staff-accidental--key").first().textContent(), "♭♭");
      assert.equal(await page.locator(".staff-meter").first().textContent(), "7");
      await click("#metro-toggle");
      await page.fill("#metro-bpm", "120");
      await page.fill("#metro-meter", "4/4");
      await page.selectOption("#metro-key", "auto");
    } finally {
      await dialog.locator(".icon-close").click();
      await dialog.waitFor({ state: "detached" });
    }
    assert.equal(await page.locator("#stage-metronome.is-active").count(), 0);
    await click("#stage-metronome");
    await click("#metro-toggle");
    await dialog.locator(".icon-close").click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.locator("#stage-metronome.is-active").count(), 1);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.equal(await page.locator("#stage-metronome.is-active").count(), 0);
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
  await check("S8.dual88Portrait", async () => {
    try {
      await click('[data-dock-kb-mode="dual88"]');
      for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 800 }, { width: 412, height: 915 }]) {
        await page.setViewportSize(viewport);
        await nextPaint();
        await nextPaint();
        const visible = await page.locator(".piano-scroller").evaluate(scroller => {
          const keys = [...scroller.querySelectorAll(".piano-key")];
          return {
            overflow: scroller.scrollWidth - scroller.clientWidth,
            reachable: keys.filter(key => {
              const box = key.getBoundingClientRect();
              const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height * 0.82);
              return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && key.contains(hit);
            }).length,
          };
        });
        assert.deepEqual(visible, { overflow: 0, reachable: 88 }, `dual88 at ${viewport.width}px`);
      }
      for (const midi of [21, 22, 59, 60, 61, 108]) {
        await pointer(key(midi), "pointerdown");
        await active(midi, "1");
        await pointer(key(midi), "pointerup");
        await active(midi, "0");
      }
      await checkPedal(".dual-ped-btn", ".dual-ped-lock");
    } finally {
      await page.setViewportSize(portrait);
      await click('[data-dock-kb-mode="zoom"]');
    }
  });
  await check("S8.portraitChordToolbar", async () => {
    for (const width of [320, 390, 768, 820]) {
      await checkLayout({ width, height: 950 });
      const toolbar = page.locator(".stage-quick-pills");
      const snapshot = () => toolbar.evaluate(el => {
        const rect = node => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return [x, y, width, height];
        };
        return [rect(el), ...Array.from(el.querySelectorAll("button"), rect)];
      });
      const chord = page.locator("#stage-chord-name");
      const notes = page.locator("#stage-notes-strip");
      const before = await snapshot();
      const [chordText, notesText] = await Promise.all([chord.textContent(), notes.textContent()]);
      try {
        await chord.evaluate(el => { el.textContent = "B-flat major seventh sharp eleventh over F"; });
        await notes.evaluate(el => { el.textContent = "C4 · E♭4 · G4 · B♭4 · D5 · F♯5 · A5 · ".repeat(6); });
        assert.deepEqual(await snapshot(), before, `Chord labels moved toolbar buttons at ${width}px`);
        assert(before[0][0] + before[0][2] <= width + 1, `Toolbar overflows the page at ${width}px`);
      } finally {
        await chord.evaluate((el, value) => { el.textContent = value; }, chordText);
        await notes.evaluate((el, value) => { el.textContent = value; }, notesText);
      }
    }
  });
  await check("S8.pitchSwitchLiveInput", async () => {
    await checkLayout(portrait);
    const tuning = page.locator("#stage-tuning-btn");
    for (const hz of [442, 440]) {
      if (hz === 442) await tuning.tap();
      else await tuning.click();
      assert.equal(await tuning.textContent(), `${hz} Hz`);
      const beforeTouch = await countStarts();
      await pointer(key(60), "pointerdown");
      await expectSound(beforeTouch);
      await active(60, "1");
      await pointer(key(60), "pointerup");
      await active(60, "0");

      const box = await key(60).boundingBox();
      assert(box, "C4 is not visible");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
      const beforeMouse = await countStarts();
      await page.mouse.down();
      try {
        await expectSound(beforeMouse);
        await active(60, "1");
      } finally {
        await page.mouse.up();
      }
      await active(60, "0");

      const beforeTap = await countStarts();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.8);
      await expectSound(beforeTap);
      await active(60, "0");
    }
  });
  await check("S8.landscape", () => checkLayout(landscape, "915x412.png"));
  async function playVisibleKeys(mode) {
    const targets = await page.locator(".piano-scroller").evaluate(scroller => {
      const bounds = scroller.getBoundingClientRect();
      const left = Math.max(0, bounds.left), right = Math.min(innerWidth, bounds.right);
      return Array.from(scroller.querySelectorAll(".piano-track")).flatMap(track => {
        const candidates = Array.from(track.querySelectorAll(".piano-key--white"), element => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { midi: element.dataset.midi, x: x + width / 2, y: y + height * 0.82 };
        }).filter(point => point.x >= left + 4 && point.x <= right - 4 && point.y >= 0 && point.y < innerHeight);
        const midpoint = Math.floor(candidates.length / 2);
        return candidates.slice(midpoint - 1, midpoint + 1);
      });
    });
    assert.equal(targets.length, mode === "dual88" ? 4 : 2, "Expected two reachable notes per row");
    for (const { midi, x, y } of targets) {
      const target = key(midi);
      const covering = await target.evaluate((el, point) => {
        const hit = document.elementFromPoint(point.x, point.y);
        return el.contains(hit) ? "" : `${innerWidth}×${innerHeight} at ${point.x},${point.y}: ${hit?.outerHTML.slice(0, 160)}`;
      }, { x, y });
      assert.equal(covering, "", `Key ${midi} (${mode}) is covered`);
      const before = await countStarts();
      await page.touchscreen.tap(x, y);
      await expectSound(before);
      await active(midi, "0");
      // Hold a real pointer so the highlight is observable across paint
      // boundaries even when a simulated touch tap starts and ends together.
      await page.mouse.move(x, y);
      const beforeHold = await countStarts();
      await page.mouse.down();
      try {
        await active(midi, "1");
        await expectSound(beforeHold);
      } finally {
        await page.mouse.up();
      }
      await active(midi, "0");
    }
  }

  await check("S8.rotateLiveTouch", async () => {
    const variants = [
      [portrait, { width: 844, height: 390 }],
      [{ width: 768, height: 1024 }, { width: 1024, height: 768 }],
    ];
    try {
      for (const [upright, sideways] of variants) {
        await page.setViewportSize(upright);
        await page.reload();
        await click("#audio-enter");
        for (const mode of ["zoom", "dual88"]) {
          await click(`[data-dock-kb-mode="${mode}"]`);
          // On reload the app centers C4 asynchronously. Verify that initial
          // position before recording hit targets, never after a rotation.
          if (mode === "zoom") {
            await page.waitForFunction(() => {
              const scroller = document.querySelector(".piano-scroller");
              const middleC = scroller.querySelector('[data-midi="60"]');
              const center = middleC.offsetLeft + middleC.offsetWidth / 2;
              return Math.abs(center - scroller.scrollLeft - scroller.clientWidth / 2) <= 2;
            });
          }
          await playVisibleKeys(mode);
          await page.setViewportSize(sideways);
          await nextPaint();
          await playVisibleKeys(mode);
          await page.setViewportSize(upright);
          await nextPaint();
          await playVisibleKeys(mode);
        }
      }
    } finally {
      await page.setViewportSize(landscape);
      await click('[data-dock-kb-mode="zoom"]');
    }
  });

  await check("S8.rotationSettledGeometry", async () => {
    const dock = page.locator("#piano-dock");
    try {
      await checkLayout(portrait);
      await checkLayout({ width: 844, height: 390 });
      await page.evaluate(async () => {
        // The rotation event can precede the final dock position. Model its
        // late movement without another scroll or change in observed sizes.
        window.dispatchEvent(new Event("orientationchange"));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        document.querySelector("#piano-dock").style.transform = "translateY(-230px)";
      });
      await page.waitForTimeout(400);
      await playVisibleKeys("zoom");
    } finally {
      await dock.evaluate(el => { el.style.transform = ""; });
      await checkLayout(landscape);
    }
  });
  await check("S8.landscapeToPortraitTopHud", async () => {
    try {
      await checkLayout({ width: 915, height: 412 });
      await page.evaluate(() => {
        document.querySelector(".stage-quick-pills").scrollLeft = 180;
      });
      await checkLayout({ width: 412, height: 915 });
      await page.evaluate(() => window.dispatchEvent(new Event("orientationchange")));
      await page.waitForTimeout(360);
      const stats = await page.evaluate(() => {
        const hud = document.querySelector(".stage-top-hud").getBoundingClientRect();
        const topbar = document.querySelector(".topbar").getBoundingClientRect();
        const pillsWrap = document.querySelector(".stage-quick-pills");
        const pills = [...pillsWrap.querySelectorAll(":scope > button")];
        const staffSvg = document.querySelector(".stage-staff-mount .staff-svg")?.getBoundingClientRect();
        const dockOverflow = [...document.querySelectorAll(".piano-dock__bar button, .piano-dock__bar input")]
          .filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > innerWidth + 1)
          .map(el => el.id || el.textContent.trim());
        return {
          topbarH: Math.round(topbar.height),
          hudBelowTopbar: hud.top >= topbar.bottom - 1,
          staffBelowHud: !staffSvg || staffSvg.top >= hud.bottom - 1,
          pillHeights: [...new Set(pills.map(b => Math.round(b.getBoundingClientRect().height)))],
          pillTops: [...new Set(pills.map(b => Math.round(b.getBoundingClientRect().top)))],
          scrollLeft: Math.round(pillsWrap.scrollLeft),
          dockOverflow,
        };
      });
      assert.ok(stats.topbarH <= 60, `topbar wrapped: ${stats.topbarH}`);
      assert.equal(stats.hudBelowTopbar, true, "stage-top-hud must not overlap topbar");
      assert.equal(stats.staffBelowHud, true, "staff SVG must not overlap stage-top-hud");
      assert.equal(stats.pillHeights.length, 1, `uneven pill heights: ${stats.pillHeights}`);
      assert.equal(stats.pillTops.length, 1, `uneven pill vertical alignment: ${stats.pillTops}`);
      assert.equal(stats.scrollLeft, 0, "quick pills scrollLeft should reset after rotation");
      assert.deepEqual(stats.dockOverflow, [], "dock controls must fit portrait width");
    } finally {
      await checkLayout(landscape);
    }
  });
  await check("S8.positionOnlyGeometry", async () => {
    await checkLayout(portrait);
    await click('[data-dock-kb-mode="zoom"]');
    await key(60).scrollIntoViewIfNeeded();
    await nextPaint();
    await nextPaint();
    const dock = page.locator("#piano-dock");
    const before = await key(60).boundingBox();
    assert(before);
    try {
      // Model a position-only change from a viewport shift. Use a non-bubbling
      // scroll outside the piano scroller, which already refreshes geometry.
      await dock.evaluate(el => {
        el.style.transform = "translateY(-230px)";
        document.querySelector(".stage-quick-pills").dispatchEvent(new Event("scroll"));
      });
      await nextPaint();
      await nextPaint();
      const after = await key(60).boundingBox();
      assert(after && after.y < before.y);
      assert.deepEqual([after.width, after.height], [before.width, before.height]);
      const starts = await countStarts();
      await pointer(key(60), "pointerdown");
      await expectSound(starts);
      await active(60, "1");
    } finally {
      await pointer(key(60), "pointerup");
      await dock.evaluate(el => { el.style.transform = ""; });
      await page.locator(".stage-quick-pills").dispatchEvent("scroll", { bubbles: false });
      await page.setViewportSize(landscape);
      await nextPaint();
    }
  });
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
  await check("keyboard.concert", async () => {
    const toggle = page.locator("#dock-key-style");
    const style = page.locator('#settings-dialog [data-pref="keyStyle"]');
    const bounds = () => page.locator(".piano-key").evaluateAll(keys =>
      keys.map(key => key.getBoundingClientRect().toJSON()));
    const hasSurface = () => key(60).evaluate(el => getComputedStyle(el, "::after").content !== "none");
    assert.equal(await style.inputValue(), "classic");
    for (const mode of ["dual88", "zoom"]) {
      await click(`[data-dock-kb-mode="${mode}"]`);
      await key(60).scrollIntoViewIfNeeded();
      await nextPaint();
      const before = await bounds();
      await pointer(key(60), "pointerdown");
      await active(60, "1");
      await toggle.click();
      assert.equal(await style.inputValue(), "concert");
      assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      assert.equal(await key(60).getAttribute("data-active"), "1");
      assert.deepEqual(await bounds(), before);
      assert.equal(await hasSurface(), true);
      await pointer(key(60), "pointerup");
      await active(60, "0");
      const pedal = page.locator(mode === "zoom" ? "#stage-sustain-btn" : ".dual-ped-btn");
      await pointer(pedal, "pointerdown", .5, .75);
      await pointer(pedal, "pointermove", .5, .25);
      await nextPaint();
      const depth = await pedal.evaluate(el => Number(el.style.getPropertyValue("--pedal-depth")));
      assert(Math.abs(depth - .5) < .02);
      await pointer(pedal, "pointerup");
      await click("#open-settings-btn");
      await style.selectOption("classic");
      await click("#settings-dialog [data-close-dialog]");
      assert.equal(await toggle.getAttribute("aria-pressed"), "false");
      assert.equal(await hasSurface(), false);
      assert.deepEqual(await bounds(), before);
    }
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
      assert.equal(first.keyStyle, "classic");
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
      await setting("keyStyle").selectOption("concert");
      await setting("velocityHints").check();
      await setting("glissando").uncheck();
      await setting("splitKey").uncheck();
      await setting("gestureLock").uncheck();
      await setting("leverVelocity").uncheck();
      await isolated.locator("#settings-dialog [data-close-dialog]").click();
      const expected = {profile:"bright_concert",volume:.54,zoom:.62,mode:"zoom",keyHints:true,
        keyStyle:"concert",
        tuning:442,space:"hall",velocityHints:true,glissando:false,splitKey:false,gestureLock:false,leverVelocity:false};
      assert.deepEqual((await stored()).prefs,expected);
      await isolated.reload();
      await enter();
      assert.deepEqual(await stored(),{prefs:expected,legacy:[null,null,null]});
      assert.equal(await isolated.locator("#dock-key-style").getAttribute("aria-pressed"),"true");
      assert.equal(await setting("keyStyle").inputValue(),"concert");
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
      assert.match(await isolated.locator("#settings-dialog").textContent(),/Apache-2\.0.*MITNC-1\.0/s);
      assert.deepEqual(uiErrors,[]);
      await isolated.evaluate(() => localStorage.setItem("jf_prefs_v1", JSON.stringify({ keyStyle: "unknown" })));
      await isolated.reload();
      await enter();
      assert.equal(await setting("keyStyle").inputValue(), "classic");
      assert.equal(await isolated.locator("#dock-key-style").getAttribute("aria-pressed"), "false");
    } finally {
      await isolated.close();
    }
  });
  await check("T11.offlineReload", async () => {
    const fresh = await browser.newContext(options.device
      ? { ...devices["iPhone 13"], locale: "zh-CN" }
      : { viewport: desktop, locale: "zh-CN" });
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
        (await (await fetch("assets/samples/v3-iowa-clean/manifest.json")).json()).map(row => row.url));
      assert.equal(media.length > 100, true, "expected complete sample manifest");
      media.push(...Object.values(DEMO_PERFORMANCES).map(demo => demo.midiUrl));
      // clients.claim() can run before the media warmup has finished.
      const deadline = Date.now() + 30000;
      let missing;
      do {
        missing = await tab.evaluate(async paths => {
          const cache = await caches.open("jf-samples-v3-iowa-clean");
          const cached = new Set((await cache.keys()).map(req => req.url));
          return paths.filter(path => !cached.has(new URL(path, location.href).href));
        }, media);
        if (!missing.length) break;
        await tab.waitForTimeout(250);
      } while (Date.now() < deadline);
      assert.deepEqual(missing, [], "media missing before offline reload");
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
      await tab.locator("#stage-jukebox-btn").click();
      await tab.locator('[data-similar-toggle="bach_bwv846"]').click();
      const starts = await tab.evaluate(() => window.offlineSampleStarts);
      await tab.locator('.jukebox-sim-play[data-demo-key="bach_bwv846_fugue"]').click();
      await tab.waitForFunction(n => window.offlineSampleStarts > n, starts);
    } finally {
      await fresh.close();
    }
  });
  await check("S10.i18n", async () => {
    const jaCtx = await browser.newContext({ viewport: desktop, locale: "ja-JP" });
    try {
      const jaPage = await jaCtx.newPage();
      await jaPage.goto(url);
      assert.equal(await jaPage.evaluate(() => document.documentElement.lang), "ja");
      assert.equal(await jaPage.locator("#open-settings-btn").textContent(), "設定");
      await jaPage.locator("#audio-enter").click();
      await jaPage.locator("#stage-jukebox-btn").click();
      assert.equal(
        await jaPage.locator('.jukebox-item[data-demo-key="ravel_pavane"]').textContent(),
        "ラヴェル · 亡き王女のためのパヴァーヌ"
      );
      await jaPage.locator("#stage-jukebox-close").click();
    } finally {
      await jaCtx.close();
    }

    const enCtx = await browser.newContext({ viewport: desktop, locale: "en-US" });
    try {
      const enPage = await enCtx.newPage();
      await enPage.goto(url);
      assert.equal(await enPage.evaluate(() => document.documentElement.lang), "en");
      assert.equal(await enPage.locator("#open-settings-btn").textContent(), "Settings");
      await enPage.locator("#audio-enter").click();
      await enPage.locator("#open-settings-btn").click();
      await enPage.locator("#settings-lang").selectOption("ja");
      assert.equal(await enPage.evaluate(() => document.documentElement.lang), "ja");
      assert.equal(await enPage.locator("#settings-title").textContent(), "設定");
      await enPage.reload();
      assert.equal(await enPage.evaluate(() => document.documentElement.lang), "ja");
      assert.equal(await enPage.locator("#open-settings-btn").textContent(), "設定");
    } finally {
      await enCtx.close();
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
