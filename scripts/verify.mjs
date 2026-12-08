#!/usr/bin/env node
// verify.mjs — 自动化验收的唯一入口（取代 AGENTS.md §7 中逐条手敲的命令）。
// 按当前步骤自动启用对应检查（「T2 起」「T7 起」等），输出逐项结果表；任一项 FAIL 时退出码为 1。
//
//   node scripts/verify.mjs                 # 当前步骤，完整检查（含 smoke 与探针）
//   node scripts/verify.mjs --quick         # 沙箱内 / Stop 钩子用：跳过 smoke、探针与「必须已提交」
//   node scripts/verify.mjs --task T7 --base <ref> --json out.json --screens <dir> --browsers chromium,firefox,webkit
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  ROOT, STEPS, abs, atLeast, currentStepId, git, gitTry, lines, loadState, matchAny, node,
  protectedPatterns, resolveBase, scopePatterns, stepIndex, stepOf, revParse,
} from "./lib/handoff-lib.mjs";

const argv = process.argv.slice(2);
const opt = (name, def = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def;
};
const flag = (name) => argv.includes(`--${name}`);

const id = (opt("task") ?? currentStepId()).toUpperCase();
if (!stepOf(id)) {
  console.error(`未知步骤：${id}`);
  process.exit(2);
}
const quick = flag("quick");
const base = opt("base") ?? resolveBase(id);
const browsers = (opt("browsers") ?? "chromium").split(",").map((s) => s.trim()).filter(Boolean);
const screens = opt("screens");
const jsonOut = opt("json");
const allow = loadState().current?.allowScope ?? [];

const results = [];
const add = (key, label, r) => results.push({ key, label, ...r });
const pass = (detail = "") => ({ status: "PASS", detail });
const fail = (detail) => ({ status: "FAIL", detail });
const warn = (detail) => ({ status: "WARN", detail });
const skip = (detail) => ({ status: "SKIP", detail });

const NOT_VENDOR = ":(exclude)web/vendor";
function grepEmpty(pattern, pathspecs, { pcre = false } = {}) {
  const r = gitTry(["grep", "-n", "--untracked", pcre ? "-P" : "-E", pattern, "--", ...pathspecs]);
  if (r.code === 1) return pass("无匹配");
  if (r.code === 0) return fail(lines(r.out).slice(0, 30).join("\n"));
  return fail(`git grep 出错：${r.err.trim()}`);
}
const tracked = (prefix) => lines(gitTry(["ls-files", "-co", "--exclude-standard", "--", prefix]).out);
const showAt = (ref, file) => {
  const r = gitTry(["show", `${ref}:${file}`]);
  return r.code === 0 ? r.out : null;
};
const tail = (s, n = 40) => lines(s).slice(-n).join("\n");

// ---------- 1. 红线自检（git grep，输出应为空） ----------
const GREPS = [
  { key: "G1", from: "T2", label: "零后端：/api/、BASE_PATH、withBase、credentials、qrcode", pattern: "/api/|BASE_PATH|withBase|credentials|qrcode", paths: ["web", NOT_VENDOR] },
  { key: "G2", from: "T2", label: "已剥离功能不得回流", pattern: "quiz-module|memory-module|library-module|roulette-module|mobile-app|mobile\\.html|ipad\\.html|flashFeedback|playFeedback", paths: ["web", NOT_VENDOR] },
  { key: "G3", from: "T4", label: "core 不访问 DOM", pattern: "document\\.|getBoundingClientRect|elementFromPoint", paths: ["web/js/core"] },
  { key: "G4", from: "T7", label: "热路径无 elementFromPoint", pattern: "elementFromPoint", paths: ["web/js"] },
  { key: "G5", from: "T7", label: "ui 不调私有方法、不直接调 audio/engine", pattern: "(?<!this)\\._[A-Za-z]|\\b(audio|engine)\\.[A-Za-z]", paths: ["web/js/ui"], pcre: true },
  { key: "G6", from: "T7", label: "ui 不在 JS 中写颜色", pattern: "style\\.(color|background|backgroundColor|fill|stroke|borderColor)\\s*=|setProperty\\(\\s*['\"][\\w-]*colou?r", paths: ["web/js/ui"] },
  { key: "G7", from: "T1", label: "PDF.js 不得 isEvalSupported: true", pattern: "isEvalSupported:\\s*true", paths: ["web", NOT_VENDOR] },
];
for (const g of GREPS) {
  if (!atLeast(id, g.from)) add(g.key, g.label, skip(`${g.from} 起启用`));
  else add(g.key, g.label, grepEmpty(g.pattern, g.paths, { pcre: g.pcre }));
}

// ---------- 2. 语法检查 ----------
{
  const files = [...tracked("web/js"), ...tracked("scripts"), ...tracked("tests")].filter((f) => /\.(m?js)$/.test(f) && existsSync(abs(f)));
  const bad = [];
  for (const f of files) {
    const r = node(["--check", f], { capture: true });
    if (r.code !== 0) bad.push(`${f}\n${tail(r.err, 6)}`);
  }
  add("N1", `node --check（${files.length} 个文件）`, bad.length ? fail(bad.join("\n\n")) : pass());
}

// ---------- 3. 单测 ----------
{
  const files = tracked("tests").filter((f) => f.endsWith(".test.mjs") && existsSync(abs(f)));
  if (!files.length) add("N2", "node --test tests/", skip("还没有 tests/*.test.mjs"));
  else {
    const r = node(["--test", ...files], { capture: true, timeoutMs: 10 * 60_000 });
    add("N2", `node --test（${files.length} 个文件）`, r.code === 0 ? pass(tail(r.out, 8)) : fail(tail(r.out + r.err, 60)));
  }
}

// ---------- 4. 测试不得删减或放宽 ----------
{
  const countTests = (t) => (t.match(/\b(?:test|it)\s*\(/g) ?? []).length;
  const countSkips = (t) => (t.match(/\.(?:skip|todo)\s*\(|\{\s*(?:skip|todo)\s*:\s*(?!false)/g) ?? []).length;
  const problems = [];
  const baseTests = lines(gitTry(["ls-tree", "-r", "--name-only", base, "--", "tests"]).out).filter((f) => f.endsWith(".test.mjs"));
  for (const f of baseTests) {
    const before = showAt(base, f);
    if (!existsSync(abs(f))) {
      problems.push(`${f} 被删除`);
      continue;
    }
    const now = readFileSync(abs(f), "utf8");
    if (countTests(now) < countTests(before)) problems.push(`${f}：用例数 ${countTests(before)} → ${countTests(now)}`);
    if (countSkips(now) > countSkips(before)) problems.push(`${f}：skip/todo ${countSkips(before)} → ${countSkips(now)}`);
  }
  const smokeIds = (t) => new Set([...(t ?? "").matchAll(/\bcheck\(\s*(['"`])([^'"`]+?)\1/g)].map((m) => m[2]));
  const smokeBefore = showAt(base, "scripts/smoke.mjs");
  if (smokeBefore) {
    if (!existsSync(abs("scripts/smoke.mjs"))) problems.push("scripts/smoke.mjs 被删除");
    else {
      const now = smokeIds(readFileSync(abs("scripts/smoke.mjs"), "utf8"));
      const missing = [...smokeIds(smokeBefore)].filter((x) => !now.has(x));
      if (missing.length) problems.push(`smoke 检查项被删除：${missing.join(", ")}`);
    }
  }
  add("S2", "单测与 smoke 只增不减", problems.length ? fail(problems.join("\n")) : pass(`对比基线 ${base.slice(0, 8)}`));
}

// ---------- 5. 改动范围 ----------
const changed = [
  ...new Set([
    ...lines(gitTry(["diff", "--name-only", "--no-renames", base]).out),
    ...lines(gitTry(["ls-files", "-o", "--exclude-standard"]).out),
  ]),
].sort();
{
  // 只由 chore(handoff) 提交改过的文件（进度表、人工更新交接门禁）不算执行方越界；执行方不能用这个前缀提交（钩子拦截）
  const choreOnly = new Set();
  {
    const chore = new Set();
    const other = new Set();
    for (const block of gitTry(["log", "--format=%x01%s", "--name-only", "--no-renames", `${base}..HEAD`]).out.split("\x01").slice(1)) {
      const [subject, ...files] = block.split("\n");
      for (const f of files.map((s) => s.trim()).filter(Boolean)) (subject.startsWith("chore(handoff)") ? chore : other).add(f);
    }
    const dirty = new Set([...lines(gitTry(["diff", "--name-only", "HEAD"]).out), ...lines(gitTry(["ls-files", "-o", "--exclude-standard"]).out)]);
    for (const f of chore) if (!other.has(f) && !dirty.has(f)) choreOnly.add(f);
  }
  const mine = changed.filter((f) => !choreOnly.has(f));
  const patterns = [...scopePatterns(id), ...allow];
  const prot = protectedPatterns();
  const out = mine.filter((f) => !matchAny(f, patterns));
  const hitProt = mine.filter((f) => matchAny(f, prot) && !matchAny(f, allow));
  const msg = [];
  if (out.length) msg.push(`「涉及」与例外以外的文件：\n  ${out.join("\n  ")}`);
  if (hitProt.length) msg.push(`受保护文件被改：\n  ${hitProt.join("\n  ")}`);
  add("S1", `只改「涉及」文件（${mine.length} 个改动）`, msg.length ? fail(msg.join("\n")) : pass(mine.join(", ").slice(0, 300)));
}

// ---------- 6. 编码与换行 ----------
{
  const TEXT = /\.(m?js|css|html|md|json|py|txt|toml|webmanifest|ya?ml|svg)$|(^|\/)(_headers|\.gitignore|\.gitattributes)$/;
  const bad = [];
  for (const f of changed) {
    if (!TEXT.test(f) || f.startsWith("web/vendor/") || !existsSync(abs(f))) continue;
    const buf = readFileSync(abs(f));
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) bad.push(`${f}：含 BOM`);
    if (buf.includes(0)) bad.push(`${f}：含 NUL 字节（疑似 UTF-16）`);
    if (buf.includes("\r\n")) bad.push(`${f}：含 CRLF`);
    try {
      const t = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      const before = showAt(base, f);
      const rep = (s) => (s.match(/�/g) ?? []).length;
      if (rep(t) > rep(before ?? "")) bad.push(`${f}：新增了 U+FFFD 乱码字符`);
    } catch {
      bad.push(`${f}：不是合法 UTF-8`);
    }
  }
  add("E1", "UTF-8 无 BOM、LF、无乱码", bad.length ? fail(bad.join("\n")) : pass());
}

// ---------- 7. 提交 ----------
{
  const subjects = lines(gitTry(["log", "--format=%s", `${base}..HEAD`]).out);
  const re = /^(chore\(handoff\)|[TU]\d{1,2}(-part\d+|-fix|-assets)?): \S/;
  const bad = subjects.filter((s) => !re.test(s));
  add("C1", "提交信息格式 TN: / TN-partK: / TN-fix:", bad.length ? fail(bad.join("\n")) : pass(`${subjects.length} 个提交`));
  const dirty = lines(gitTry(["status", "--porcelain"]).out);
  if (quick) add("C2", "工作区已提交", dirty.length ? warn(`未提交：${dirty.length} 个文件`) : pass());
  else add("C2", "工作区已提交", dirty.length ? fail(dirty.slice(0, 20).join("\n")) : pass());
}

// ---------- 8. innerHTML 新增点（交审查人工确认，不判失败） ----------
{
  const added = lines(gitTry(["diff", "-U0", base, "--", "web/js"]).out).filter((l) => l.startsWith("+") && !l.startsWith("+++") && l.includes("innerHTML"));
  add("H1", "新增 innerHTML（须确认未写入用户字符串）", added.length ? warn(added.join("\n")) : pass("无新增"));
}

// ---------- 9. 资产不变量（T1 起） ----------
{
  const dir = abs("web/assets/samples/v1");
  if (!existsSync(dir)) add("A1", "采样 30/88/30、清单一致、总量 <10MB", id === "T1" ? skip("资产尚未生成（handoff finish T1 时生成）") : fail("web/assets/samples/v1 不存在"));
  else {
    const want = { pp: 30, mf: 88, ff: 30 };
    const msg = [];
    let total = 0, count = 0;
    for (const [layer, n] of Object.entries(want)) {
      const d = path.join(dir, layer);
      const files = existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".mp3")) : [];
      if (files.length !== n) msg.push(`${layer}：${files.length} 个（应为 ${n}）`);
      for (const f of files) {
        const sz = statSync(path.join(d, f)).size;
        total += sz;
        count++;
        if (sz >= 25 * 1024 * 1024) msg.push(`${layer}/${f} ≥ 25MiB`);
      }
    }
    if (total >= 10 * 1000 * 1000) msg.push(`总量 ${(total / 1e6).toFixed(2)} MB ≥ 10 MB`);
    try {
      const m = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
      if (m.length !== count) msg.push(`manifest 条目 ${m.length} ≠ 磁盘文件 ${count}`);
      const missing = m.filter((e) => !existsSync(abs(path.posix.join("web", e.url.replace(/^\.?\//, "")))));
      if (missing.length) msg.push(`manifest 指向不存在的文件：${missing.slice(0, 5).map((e) => e.url).join(", ")}`);
    } catch (e) {
      msg.push(`manifest.json 读取失败：${e.message}`);
    }
    add("A1", "采样 30/88/30、清单一致、总量 <10MB", msg.length ? fail(msg.join("\n")) : pass(`${count} 个文件，${(total / 1e6).toFixed(2)} MB`));
  }
}

// ---------- 10. UI 阶段预算（U1 起） ----------
if (atLeast(id, "U1")) {
  const u1 = revParse("jf/U1-base");
  if (!u1) add("B1", "UI 预算：新增 CSS ≤40KB、不新增图片", skip("缺少 jf/U1-base 标签"));
  else {
    const cssNow = tracked("web/css").filter((f) => f.endsWith(".css") && existsSync(abs(f))).reduce((s, f) => s + statSync(abs(f)).size, 0);
    const cssThen = lines(gitTry(["ls-tree", "-r", "-l", u1, "--", "web/css"]).out).reduce((s, l) => s + (Number(l.split(/\s+/)[3]) || 0), 0);
    const imgs = lines(gitTry(["diff", "--name-only", "--diff-filter=A", u1, "--", "web"]).out).filter((f) => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(f));
    const msg = [];
    if (cssNow - cssThen > 40 * 1024) msg.push(`CSS 增加 ${((cssNow - cssThen) / 1024).toFixed(1)} KB > 40 KB`);
    if (imgs.length) msg.push(`新增图片：${imgs.join(", ")}`);
    add("B1", "UI 预算：新增 CSS ≤40KB、不新增图片", msg.length ? fail(msg.join("\n")) : pass(`CSS +${((cssNow - cssThen) / 1024).toFixed(1)} KB`));
  }
}

// ---------- 11. smoke 与探针（完整模式） ----------
const PROBES = [
  { key: "P1", file: "scripts/smoke.mjs", from: "T2", label: "smoke S1–S9", perBrowser: true },
  { key: "P2", file: "scripts/audio-probe.mjs", from: "T4", label: "音频离线渲染探针（削波 / 咔哒 / 半踏板）" },
  { key: "P3", file: "scripts/perf.mjs", from: "T7", label: "性能探针（无强制回流、noteOn 视觉 ≤1ms）" },
  { key: "P4", file: "scripts/ui-budget.mjs", from: "T11", label: "UI 预算探针（DOM ≤700、backdrop-filter）" },
];
for (const p of PROBES) {
  if (!atLeast(id, p.from)) {
    add(p.key, p.label, skip(`${p.from} 起启用`));
    continue;
  }
  if (!existsSync(abs(p.file))) {
    const mandatory = id !== p.from; // 创建它的 Task 之后必须存在
    add(p.key, p.label, mandatory ? fail(`${p.file} 不存在`) : quick ? skip(`${p.file} 尚未创建`) : fail(`${p.file} 应在 ${p.from} 中创建`));
    continue;
  }
  if (quick) {
    add(p.key, p.label, skip("--quick：由 handoff finish 在沙箱外运行"));
    continue;
  }
  for (const b of p.perBrowser ? browsers : [null]) {
    const args = [p.file];
    if (b) args.push("--browser", b);
    if (screens && b === browsers[0]) {
      mkdirSync(screens, { recursive: true });
      args.push("--screens", screens);
    }
    const r = node(args, { capture: true, timeoutMs: 15 * 60_000 });
    add(b ? `${p.key}-${b}` : p.key, b ? `${p.label}（${b}）` : p.label, r.code === 0 ? pass(tail(r.out, 12)) : fail(tail(r.out + r.err, 60)));
  }
}

// ---------- 输出 ----------
const order = { FAIL: 0, WARN: 1, PASS: 2, SKIP: 3 };
const width = Math.max(...results.map((r) => r.label.length));
console.log(`\nverify ${id}  基线 ${base.slice(0, 8)}  ${quick ? "(quick)" : "(full)"}`);
for (const r of results) console.log(`${r.status.padEnd(4)}  ${r.key.padEnd(12)} ${r.label.padEnd(width)}  ${(lines(r.detail)[0] ?? "").slice(0, 100)}`);
const failed = results.filter((r) => r.status === "FAIL");
for (const r of [...results].sort((a, b) => order[a.status] - order[b.status]).filter((r) => r.status === "FAIL" || r.status === "WARN")) {
  console.log(`\n--- ${r.status} ${r.key} ${r.label}\n${r.detail}`);
}
console.log(`\n结果：${failed.length ? `FAIL（${failed.map((r) => r.key).join(", ")}）` : "全部通过"}`);
if (jsonOut) {
  mkdirSync(path.dirname(path.resolve(jsonOut)), { recursive: true });
  writeFileSync(jsonOut, JSON.stringify({ step: id, base, quick, at: new Date().toISOString(), ok: !failed.length, results }, null, 2), "utf8");
}
process.exit(failed.length ? 1 : 0);
