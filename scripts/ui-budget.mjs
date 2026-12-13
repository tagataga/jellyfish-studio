import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values: { url } } = parseArgs({ options: { url: { type: "string" } } });
const root = fileURLToPath(new URL("../web/", import.meta.url));
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".mp3": "audio/mpeg", ".mid": "audio/midi",
  ".webmanifest": "application/manifest+json" };

let server, browser;
const failures = [];
try {
  let target = url;
  if (!target) {
    server = createServer(async (req, res) => {
      try {
        const reqPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
        const file = path.resolve(root, "." + (reqPath === "/" ? "/index.html" : reqPath));
        if (!file.startsWith(path.resolve(root) + path.sep)) return res.writeHead(403).end();
        const bytes = await readFile(file);
        res.writeHead(200, { "Content-Type": mime[path.extname(file)] ?? "application/octet-stream" }).end(bytes);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    target = "http://127.0.0.1:" + server.address().port + "/";
  }

  browser = await chromium.launch();
  const fixturePage = await browser.newPage();
  await fixturePage.setContent("<h1>First page</h1><h1 style='break-before:page'>Second page</h1>");
  const score = await fixturePage.pdf();
  await fixturePage.close();
  const label = (viewport, mode, scene) => viewport.width + "x" + viewport.height + " " + mode + " " + scene;

  for (const viewport of [{width:1280,height:800},{width:915,height:412}]) {
    const context = await browser.newContext({ viewport });
    try {
      const page = await context.newPage();
      await page.goto(target);
      await page.locator("#audio-enter").click();
      for (const mode of ["zoom","dual88"]) {
        await page.locator('[data-dock-kb-mode="' + mode + '"]').click();
        async function check(scene) {
          const stats = await page.evaluate(async () => {
            await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
            const keyboard = document.querySelector("#piano-keyboard-mount");
            const elements = [...document.querySelectorAll("*")];
            const describe = el => el.id ? "#" + el.id : (el.getAttribute("class") ?? el.tagName);
            const visibleRect = el => {
              const rect = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              return rect.width && rect.height && rect.left < innerWidth && rect.right > 0 &&
                rect.top < innerHeight && rect.bottom > 0 && style.visibility === "visible" &&
                !el.closest("dialog:not([open])") ? rect : null;
            };
            const zones = [...document.querySelectorAll(".piano-track,#stage-staff-mount,#stage-score-canvas-pair canvas")]
              .map(visibleRect).filter(Boolean);
            const intersect = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
            const blur = [], overlaps = [], motion = new Set();
            const hasBlur = s => [s.backdropFilter,s.webkitBackdropFilter].some(x => x && x !== "none");
            for (const el of elements) {
              const rect = visibleRect(el);
              if (!rect) continue;
              if (hasBlur(getComputedStyle(el))) {
                blur.push(describe(el));
                if (zones.some(zone => intersect(zone,rect))) overlaps.push(describe(el));
              }
              if (el.matches("dialog[open]") && hasBlur(getComputedStyle(el,"::backdrop"))) {
                blur.push(describe(el) + "::backdrop");
                if (zones.length) overlaps.push(describe(el) + "::backdrop");
              }
            }
            for (const track of document.querySelectorAll(".piano-track")) {
              for (let parent = track; parent; parent = parent.parentElement) {
                const css = getComputedStyle(parent);
                for (const key of ["transform","scale","zoom","filter","perspective"]) {
                  const value = css[key];
                  if (value && value !== "none" && !(key === "zoom" && (value === "1" || value === "normal"))) {
                    motion.add(describe(parent) + " " + key + "=" + value);
                  }
                }
              }
            }
            const promotion = [...keyboard.querySelectorAll(".piano-key,.piano-key *")]
              .filter(el => getComputedStyle(el).willChange !== "auto").map(describe);
            return { dom:elements.length, keys:keyboard.querySelectorAll(".piano-key").length,
              blur, overlaps, motion:[...motion], promotion };
          });
          const name = label(viewport, mode, scene);
          console.log(name + ": DOM " + stats.dom + ", backdrop " + stats.blur.length);
          if (stats.dom > 700) failures.push(name + ": DOM " + stats.dom + " > 700");
          if (stats.keys !== 88) failures.push(name + ": expected 88 keys, got " + stats.keys);
          if (stats.blur.length > 2) failures.push(name + ": > 2 backdrops: " + stats.blur.join(", "));
          for (const [reason, data] of [["backdrop overlap",stats.overlaps],["R2 ancestor",stats.motion],
            ["key will-change",stats.promotion]]) if (data.length) failures.push(name + ": " + reason + ": " + data.join(", "));
        }
        await check("idle");
        // Fill all ten display slots with a short, realistic alternating three-note exercise.
        await page.evaluate(async () => {
          for (let i = 0; i < 11; i++) {
            const codes = i % 2 ? ["KeyW","KeyR","KeyY"] : ["KeyQ","KeyE","KeyT"];
            for (const type of ["keydown","keyup"]) {
              for (const code of codes) window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true,cancelable:true}));
            }
            await new Promise(resolve => setTimeout(resolve,90));
          }
        });
        await check("staff");
        await page.locator("#dock-keyhints-toggle").evaluate(toggle => {
          // Mobile may hide the control but still load the saved preference.
          toggle.checked = true;
          toggle.dispatchEvent(new Event("change", { bubbles: true }));
        });
        await check("staff + key hints");
        await page.locator("#open-settings-btn").click();
        await check("settings");
        await page.locator("#settings-dialog [data-close-dialog]").click();
        await page.locator("#stage-jukebox-btn").click();
        await check("jukebox");
        await page.locator('.jukebox-filter[data-filter="all"]').click();
        for (const count of [24, 36, 37]) {
          await page.locator("[data-load-more]").click();
          assert.equal(await page.locator(".jukebox-item").count(), count);
        }
        await page.locator('[data-similar-toggle="ravel_pavane"]').click();
        await page.locator('[data-similar-pivot="ravel_barque"]').click();
        await page.locator("[data-similar-more]").click();
        await page.locator("[data-similar-more]").click();
        assert.equal(await page.locator(".jukebox-sim-row").count(), 12);
        await check("jukebox 37 + 12");
        await page.locator("#stage-jukebox-close").click();
        await page.locator(".jukebox-item").first().waitFor({ state: "detached" });
        await page.locator("#stage-score-toggle").click();
        await page.locator("#stage-score-file-input").setInputFiles({ name:"budget.pdf", mimeType:"application/pdf", buffer:score });
        await page.locator("#stage-pdf-page-readout").filter({hasText:/\/ 2/}).waitFor();
        await check("pdf");
        await page.locator("#stage-score-close").click();
      }
    } finally { await context.close(); }
  }
  assert.equal(failures.length,0,failures.join("\n"));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
}
