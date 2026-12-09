import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../web", import.meta.url));
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".png": "image/png" };
const active = '.piano-key[data-active="1"]';
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const file = path.resolve(root, "." + decodeURIComponent(pathname === "/" ? "/index.html" : pathname));
    if (!file.startsWith(root + path.sep)) return response.writeHead(403).end();
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": mime[path.extname(file)] ?? "application/octet-stream" }).end(body);
  } catch (error) {
    response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  }
});

async function runMode(browser, url, mode) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const cdp = await context.newCDPSession(page);
    await page.addInitScript(() => {
      const add = EventTarget.prototype.addEventListener;
      let seq = 0;
      EventTarget.prototype.addEventListener = function (type, listener, options) {
        if ((type === "pointerdown" || type === "pointermove") &&
            (this.classList?.contains("piano-single-shell") || this.classList?.contains("piano-dual-shell"))) {
          return add.call(this, type, function (event) {
            const name = `jf-perf:${type}:${seq++}`;
            performance.mark(name + ":start");
            try { return listener.call(this, event); }
            finally { performance.mark(name + ":end"); }
          }, options);
        }
        return add.call(this, type, listener, options);
      };
    });
    await page.goto(url);
    await page.locator("#audio-entry button").click();
    await page.locator(`[data-dock-kb-mode="${mode}"]`).click();
    await page.locator('.piano-key[data-midi="60"]').scrollIntoViewIfNeeded();

    await page.evaluate((mode) => {
      const shell = document.querySelector(mode === "dual88" ? ".piano-dual-shell" : ".piano-single-shell");
      const row = shell.querySelector(".piano-track");
      const scroller = shell.closest(".piano-scroller").getBoundingClientRect();
      const target = row.querySelector(".piano-key--white");
      const box = row.getBoundingClientRect();
      const left = Math.max(box.left, scroller.left) + 2;
      const right = Math.min(box.right, scroller.right) - 2;
      const y = box.top + box.height * 0.83;
      if (right <= left || !box.height) throw new Error("No playable row on screen");
      const event = (type, n, progress = 0) => {
        const fraction = 0.08 + (n / 9) * 0.66 + progress * 0.18;
        target.dispatchEvent(new PointerEvent(type, {
          pointerId: n + 1, pointerType: "touch", bubbles: true, cancelable: true, isPrimary: n === 0,
          clientX: left + (right - left) * fraction, clientY: y,
        }));
      };
      window.t7Probe = { event };
    }, mode);
    // Warm up audio and verify actual key handling before recording the sustained gesture.
    await page.evaluate(() => window.t7Probe.event("pointerdown", 0));
    await page.locator(active).first().waitFor({ state: "attached" });
    await page.evaluate(() => window.t7Probe.event("pointerup", 0));
    await page.waitForFunction((selector) => !document.querySelector(selector), active);

    const marks = [], layouts = [];
    cdp.on("Tracing.dataCollected", ({ value }) => {
      for (const event of value) {
        if (event.name?.startsWith("jf-perf:")) marks.push(event);
        if (event.name === "Layout" || event.name === "UpdateLayoutTree") layouts.push(event);
      }
    });
    const completed = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
    await cdp.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing", transferMode: "ReportEvents" });
    const frames = await page.evaluate(async () => {
      const { event } = window.t7Probe;
      for (let i = 0; i < 10; i++) event("pointerdown", i);
      const start = performance.now();
      let frames = 0;
      let group = 0;
      await new Promise((resolve) => {
        const tick = (now) => {
          const elapsed = now - start;
          if (elapsed >= 3000) return resolve();
          const nextGroup = Math.max(0, Math.floor(elapsed / 1000));
          // Regrip as a group across three windows to measure 30 real handler samples.
          if (nextGroup !== group) {
            for (let i = 0; i < 10; i++) event("pointerup", i);
            for (let i = 0; i < 10; i++) event("pointerdown", i);
            group = nextGroup;
          }
          frames++;
          for (let i = 0; i < 10; i++) event("pointermove", i, (1 - Math.cos(elapsed * Math.PI / 750)) / 2);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      for (let i = 0; i < 10; i++) event("pointerup", i);
      return frames;
    });
    await cdp.send("Tracing.end");
    await completed;
    assert(frames > 0, `${mode}: no move frames`);
    const starts = marks.filter((event) => event.name.endsWith(":start"));
    const ends = new Map(marks.filter((event) => event.name.endsWith(":end"))
      .map((event) => [event.name.slice(0, -4), event]));
    assert.equal(starts.length, 10 * (frames + 3), `${mode}: incorrect number of marked handlers`);
    assert.equal(ends.size, starts.length, `${mode}: incomplete trace intervals`);
    const down = [];
    const violations = [];
    for (const start of starts) {
      const end = ends.get(start.name.slice(0, -6));
      assert(end && end.ts >= start.ts && end.pid === start.pid && end.tid === start.tid, `Unmatched ${start.name}`);
      if (start.name.startsWith("jf-perf:pointerdown:")) down.push({ name: start.name, ms: (end.ts - start.ts) / 1000 });
      for (const event of layouts) {
        if (event.pid === start.pid && event.tid === start.tid && event.ts >= start.ts && event.ts < end.ts) {
          violations.push(`${start.name}: ${event.name}`);
        }
      }
    }
    assert.equal(down.length, 30);
    down.sort((a, b) => a.ms - b.ms);
    const p95 = down[Math.ceil(0.95 * down.length) - 1].ms;
    const slow = down.slice(-5).reverse().map(({ name, ms }) => `${name}=${ms.toFixed(3)}ms`).join(", ");
    assert(!violations.length, `${mode}: forced layout: ${violations.slice(0, 5).join(", ")}; slowest: ${slow}`);
    assert(p95 <= 1, `${mode}: pointerdown p95 ${p95.toFixed(3)}ms > 1ms; slowest: ${slow}`);

    for (const type of ["blur", "hidden"]) {
      await page.evaluate(() => window.t7Probe.event("pointerdown", 0));
      await page.locator(active).first().waitFor({ state: "attached" });
      await page.evaluate((type) => {
        if (type === "blur") window.dispatchEvent(new Event("blur"));
        else {
          Object.defineProperty(document, "hidden", { configurable: true, value: true });
          try { document.dispatchEvent(new Event("visibilitychange")); }
          finally { delete document.hidden; }
        }
      }, type);
      await page.waitForFunction((selector) => !document.querySelector(selector), active);
    }
    console.log(`${mode}: ${frames} frames; 0 forced layouts; p95 ${p95.toFixed(3)} ms; blur/hidden clear all keys`);
  } finally {
    await context.close();
  }
}

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  browser = await chromium.launch({ timeout: 15000 });
  const url = `http://127.0.0.1:${server.address().port}/`;
  for (const mode of ["dual88", "zoom"]) await runMode(browser, url, mode);
} finally {
  try { await browser?.close(); }
  finally { if (server.listening) await new Promise((resolve) => server.close(resolve)); }
}
