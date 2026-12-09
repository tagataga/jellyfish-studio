#!/usr/bin/env node
// check-deploy.mjs — 部署验收：对 Preview / 线上地址检查响应头与子资源可达性。
//
//   node scripts/check-deploy.mjs --url https://<preview>.pages.dev/
//
// 检查项：首页 200 HTML；assets/samples/v1/manifest.json 条目数与 URL 集合与本地清单一致；
// pp/mf/ff 各取一个确定性采样与一个示范 .mid 为 public, max-age=31536000, immutable；
// /sw.js 200 JS 且 no-cache；首页引用的第一方 CSS/脚本/图标/manifest 全部 GET 200 且类型正确。
// 任一项失败打印确切路径与原因并以非 0 退出。零依赖（仅用内置 fetch）。

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({ options: { url: { type: "string" } } });

function die(message) {
  console.error(`check-deploy: ${message}`);
  process.exit(1);
}

if (!options.url) die("缺少 --url <绝对 http(s) 地址>");
let base;
try {
  base = new URL(options.url);
} catch {
  die(`--url 不是合法 URL：${options.url}`);
}
if (base.protocol !== "http:" && base.protocol !== "https:") die(`--url 必须是 http(s) 绝对地址：${options.url}`);
// 即使部署在子路径下，相对路径也解析到部署目录：规范尾斜杠。
if (!base.pathname.endsWith("/")) base.pathname += "/";
if (base.username || base.password) die("请不要在 Preview URL 内携带凭据");
base.search = "";
base.hash = "";

const webRoot = fileURLToPath(new URL("../web", import.meta.url));
const failures = [];
const record = (where, message) => {
  failures.push(`${where}: ${message}`);
  console.error(`FAIL ${where}: ${message}`);
};

async function get(resolved) {
  const response = await fetch(resolved, { signal: AbortSignal.timeout(10000) });
  if (response.status !== 200) {
    const error = new Error(`HTTP ${response.status}${response.status >= 400 ? "（4xx/5xx）" : ""}`);
    error.response = response;
    throw error;
  }
  return response;
}

const MIME_BY_EXT = {
  ".css": ["text/css"],
  ".js": ["text/javascript", "application/javascript"],
  ".png": ["image/png"],
  ".webmanifest": ["application/manifest+json", "application/json"],
  ".html": ["text/html"],
  ".json": ["application/json"],
  ".mp3": ["audio/mpeg", "audio/mp3"],
  ".mid": ["audio/midi", "audio/x-midi", "application/x-midi", "application/octet-stream"],
};

function checkContentType(where, response, ext) {
  const allowed = MIME_BY_EXT[ext];
  if (!allowed) return;
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!allowed.includes(type)) {
    record(where, `Content-Type 应为 ${allowed.join(" / ")}，实际为 ${type || "(无)"}`);
  }
}

function checkCacheControl(where, response, expected) {
  const header = (response.headers.get("cache-control") ?? "").toLowerCase();
  const directives = header.split(",").map((s) => s.trim()).filter(Boolean);
  for (const want of expected) {
    if (!directives.includes(want)) {
      record(where, `Cache-Control 缺少 ${want}，实际为 ${header || "(无)"}`);
      return;
    }
  }
}

// ---------- 1. 首页 ----------
const homepageUrl = new URL(".", base);
let homepage;
try {
  homepage = await get(homepageUrl.href);
} catch (error) {
  record(homepageUrl.href, error.message);
  console.error(`\n结果：FAIL（${failures.length}）`);
  process.exit(1);
}
checkContentType(homepageUrl.href, homepage, ".html");
const html = await homepage.text();

// ---------- 2. 第一方引用的 CSS / 脚本 / 图标 / manifest ----------
const links = [];
const linkRe = /<link\b[^>]*>/gi;
const scriptRe = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
for (const match of html.matchAll(linkRe)) {
  const tag = match[0];
  const rel = (tag.match(/\brel\s*=\s*["']([^"']+)["']/i) ?? [])[1]?.toLowerCase() ?? "";
  const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) ?? [])[1] ?? "";
  const relevant = rel === "stylesheet" || rel === "icon" || rel === "apple-touch-icon" || rel === "manifest";
  if (relevant && href) links.push(href);
}
for (const match of html.matchAll(scriptRe)) links.push(match[1]);

// HTML lists only entry points. Audit the worker's full shell, including JS imports and PDF worker.
const localWorker = await readFile(path.join(webRoot, "sw.js"), "utf8");
const shell = localWorker.match(/const REL_ASSETS = (\[[\s\S]*?\]);/)?.[1];
if (!shell) die("本地 sw.js 缺少 REL_ASSETS");
const shellPaths = JSON.parse(shell);
for (const file of shellPaths) {
  const localUrl = new URL(file, "https://local.invalid/");
  if (localUrl.origin !== "https://local.invalid") die("非法本地外壳路径");
  try { await readFile(path.join(webRoot, localUrl.pathname === "/" ? "index.html" : localUrl.pathname.slice(1))); }
  catch { die("外壳路径在本地不存在：" + file); }
}
links.push(...shellPaths);

const seen = new Set();
for (const href of links) {
  if (href.startsWith("#") || href.startsWith("data:")) continue;
  const resolved = new URL(href, base);
  if (resolved.origin !== base.origin) continue; // 外部资源不检查
  const key = resolved.href;
  if (seen.has(key)) continue;
  seen.add(key);
  try {
    const response = await get(key);
    checkContentType(key, response, path.extname(resolved.pathname));
  } catch (error) {
    record(key, error.message);
  }
}

// ---------- 3. 采样清单：与本地清单核对条目数与 URL 集合 ----------
const localManifest = JSON.parse(await readFile(path.join(webRoot, "assets/samples/v1/manifest.json"), "utf8"));
const remoteManifestUrl = new URL("assets/samples/v1/manifest.json", base);
let remoteManifest;
try {
  const response = await get(remoteManifestUrl.href);
  checkContentType(remoteManifestUrl.href, response, ".json");
  remoteManifest = await response.json();
  if (!Array.isArray(remoteManifest)) throw new Error("不是数组");
} catch (error) {
  record(remoteManifestUrl.href, error.message);
}
if (remoteManifest) {
  if (!Array.isArray(remoteManifest)) {
    record(remoteManifestUrl.href, "不是数组");
  } else {
    if (remoteManifest.length !== localManifest.length) {
      record(remoteManifestUrl.href, `条目数 ${remoteManifest.length} ≠ 本地 ${localManifest.length}`);
    }
    const localUrls = new Set(localManifest.map((e) => e.url));
    const remoteUrls = new Set(remoteManifest.map((e) => e?.url));
    const missing = [...localUrls].filter((u) => !remoteUrls.has(u));
    const extra = [...remoteUrls].filter((u) => !localUrls.has(u));
    if (missing.length) record(remoteManifestUrl.href, `缺少 ${missing.length} 个 URL：${missing.slice(0, 5).join(", ")}`);
    if (extra.length) record(remoteManifestUrl.href, `多出 ${extra.length} 个 URL：${extra.slice(0, 5).join(", ")}`);
  }
}

// ---------- 4. 缓存头：确定性 pp/mf/ff 采样 + 一个示范 .mid ----------
const immutable = ["public", "max-age=31536000", "immutable"];
const deterministicSample = (layer) => {
  const entries = localManifest.filter((e) => e.layer === layer);
  return entries.length ? entries[0].url : null;
};
const sampleTargets = ["pp", "mf", "ff"].map(deterministicSample).filter(Boolean);
for (const url of [...sampleTargets, "assets/demos/ravel_pavane.mid"]) {
  const resolved = new URL(url, base);
  try {
    const response = await get(resolved.href);
    checkContentType(resolved.href, response, path.extname(resolved.pathname));
    checkCacheControl(resolved.href, response, immutable);
  } catch (error) {
    record(resolved.href, error.message);
  }
}

// ---------- 5. sw.js ----------
const swUrl = new URL("sw.js", base);
try {
  const response = await get(swUrl.href);
  checkContentType(swUrl.href, response, ".js");
  checkCacheControl(swUrl.href, response, ["no-cache"]);
} catch (error) {
  record(swUrl.href, error.message);
}

console.log(failures.length ? `\n结果：FAIL（${failures.length} 项）` : "\n结果：PASS");
process.exit(failures.length ? 1 : 0);
