// handoff-lib.mjs — verify.mjs / handoff.mjs / agent-guard.mjs 共用的步骤表、进度表读写、范围匹配与 git 工具。
// 只用 Node 内置模块；不进 web/。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const STATE_DIR = path.join(ROOT, ".handoff");
export const TASKS_DOC = "docs/refactor/TASKS_REFACTOR.md";
export const UI_DOC = "docs/refactor/UI_HANDOFF.md";
export const SCOPE_FILE = "docs/refactor/scope.json";

// gate: mid = 中间步骤；deferred = 真机并入后续里程碑；milestone = 里程碑（需人工）
export const STEPS = [
  { id: "T1", phase: "refactor", effort: "medium", gate: "milestone", milestone: "M1" },
  { id: "T2", phase: "refactor", effort: "medium", gate: "mid" },
  { id: "T3", phase: "refactor", effort: "medium", gate: "mid" },
  { id: "T4", phase: "refactor", effort: "high", gate: "mid" },
  { id: "T5", phase: "refactor", effort: "high", gate: "deferred", milestone: "M2" },
  { id: "T6", phase: "refactor", effort: "high", gate: "mid" },
  { id: "T7", phase: "refactor", effort: "high", gate: "milestone", milestone: "M2" },
  { id: "T8", phase: "refactor", effort: "high", gate: "mid" },
  { id: "T9", phase: "refactor", effort: "medium", gate: "mid" },
  { id: "T10", phase: "refactor", effort: "medium", gate: "mid" },
  { id: "T11", phase: "refactor", effort: "medium", gate: "milestone", milestone: "M3" },
  { id: "U1", phase: "ui", effort: "medium", gate: "mid" },
  { id: "U2", phase: "ui", effort: "medium", gate: "mid" },
  { id: "U3", phase: "ui", effort: "medium", gate: "mid" },
  { id: "U4", phase: "ui", effort: "medium", gate: "mid" },
  { id: "U5", phase: "ui", effort: "medium", gate: "mid" },
  { id: "U6", phase: "ui", effort: "medium", gate: "mid" },
  { id: "U7", phase: "ui", effort: "medium", gate: "milestone", milestone: "M4" },
];

export const MILESTONES = {
  M1: { closes: ["T1"], covers: ["T1"] },
  M2: { closes: ["T7"], covers: ["T4", "T5", "T6", "T7"] },
  M3: { closes: ["T11"], covers: ["T8", "T9", "T10", "T11"] },
  M4: { closes: ["U7"], covers: ["U1", "U2", "U3", "U4", "U5", "U6", "U7"] },
};

export const STATUS = {
  todo: "未开始",
  doing: "进行中",
  review: "待审查",
  manual: "待人工",
  done: "已验收",
  deferred: "已验收（真机并入 M2）",
};

export const isAccepted = (s) => typeof s === "string" && s.startsWith("已验收");
export const stepOf = (id) => STEPS.find((s) => s.id === String(id).toUpperCase());
export const stepIndex = (id) => STEPS.findIndex((s) => s.id === String(id).toUpperCase());
export const atLeast = (cur, from) => stepIndex(cur) >= stepIndex(from);

// ---------- 文件 ----------
export const abs = (rel) => path.join(ROOT, rel);
export const readText = (rel) => readFileSync(abs(rel), "utf8");
export function writeText(rel, text) {
  const p = abs(rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, text.replace(/\r\n/g, "\n"), "utf8");
}
export const toPosix = (p) => p.split(path.sep).join("/");
export function relFromRoot(p) {
  const r = path.isAbsolute(p) ? path.relative(ROOT, p) : path.normalize(p);
  return toPosix(r).replace(/^\.\//, "");
}
export function stepDir(id) {
  const d = path.join(STATE_DIR, id);
  mkdirSync(d, { recursive: true });
  return d;
}

// ---------- git ----------
export function git(args, opts = {}) {
  return execFileSync("git", ["-c", "core.quotepath=off", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 512 * 1024 * 1024,
    ...opts,
  });
}
export function gitTry(args) {
  const r = spawnSync("git", ["-c", "core.quotepath=off", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}
export const lines = (s) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const revParse = (ref) => {
  const r = gitTry(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return r.code === 0 ? r.out.trim() : null;
};
export const isClean = () => gitTry(["status", "--porcelain"]).out.trim() === "";

// ---------- 状态文件（.handoff/state.json，已 gitignore） ----------
const STATE_FILE = path.join(STATE_DIR, "state.json");
export function loadState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { current: null, milestones: {} };
  }
}
export function saveState(st) {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(st, null, 2), "utf8");
}

// ---------- 进度表 ----------
function tableRange(text, doc) {
  const ls = text.split("\n");
  const marker = doc === TASKS_DOC ? /^## 进度表/ : /^\*\*进度表\*\*/;
  const start = ls.findIndex((l) => marker.test(l));
  if (start < 0) throw new Error(`${doc} 中找不到进度表`);
  let i = start + 1;
  while (i < ls.length && !ls[i].startsWith("|")) i++;
  const from = i;
  while (i < ls.length && ls[i].startsWith("|")) i++;
  return { ls, from, to: i };
}
const splitRow = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const joinRow = (cells) => `| ${cells.join(" | ")} |`.replace(/\|\s{2,}\|/g, "| |").replace(/\|\s{2,}\|/g, "| |");

export function readProgress() {
  const map = new Map();
  for (const doc of [TASKS_DOC, UI_DOC]) {
    if (!existsSync(abs(doc))) continue;
    const { ls, from, to } = tableRange(readText(doc), doc);
    for (let i = from + 2; i < to; i++) {
      const cells = splitRow(ls[i]);
      const id = cells[0].split(/\s+/)[0];
      if (stepOf(id)) map.set(id, { id, doc, status: cells[1], commit: cells[2], cells });
    }
  }
  return map;
}

export function setProgress(id, { status, commit, executor, note } = {}) {
  const step = stepOf(id);
  const doc = step.phase === "ui" ? UI_DOC : TASKS_DOC;
  const { ls, from, to } = tableRange(readText(doc), doc);
  for (let i = from + 2; i < to; i++) {
    const cells = splitRow(ls[i]);
    if (cells[0].split(/\s+/)[0] !== step.id) continue;
    if (status !== undefined) cells[1] = status;
    if (commit !== undefined) cells[2] = commit;
    if (doc === TASKS_DOC && executor !== undefined) cells[3] = executor;
    if (note !== undefined) cells[cells.length - 1] = note;
    ls[i] = joinRow(cells);
    writeText(doc, ls.join("\n"));
    return doc;
  }
  throw new Error(`进度表中找不到 ${id}`);
}

export function appendLegacyIssues(id, items) {
  if (!items.length) return null;
  const step = stepOf(id);
  const doc = step.phase === "ui" ? UI_DOC : TASKS_DOC;
  const ls = readText(doc).split("\n");
  const marker = doc === TASKS_DOC ? /^## 遗留问题/ : /^\*\*遗留问题\*\*/;
  const start = ls.findIndex((l) => marker.test(l));
  if (start < 0) return null;
  let i = start + 1;
  while (i < ls.length && !ls[i].startsWith("- ")) i++;
  if (i < ls.length && /^- （空）/.test(ls[i])) ls.splice(i, 1);
  else while (i < ls.length && ls[i].startsWith("- ")) i++;
  ls.splice(i, 0, ...items.map((t) => `- ${t}`));
  writeText(doc, ls.join("\n"));
  return doc;
}

export function nextStep(progress = readProgress()) {
  return STEPS.find((s) => !isAccepted(progress.get(s.id)?.status)) ?? null;
}

// 当前步骤：state.current 优先，其次是进度表中第一个未验收的步骤
export function currentStepId() {
  const st = loadState();
  if (st.current?.id) return st.current.id;
  return nextStep()?.id ?? STEPS[STEPS.length - 1].id;
}

export function resolveBase(id) {
  const st = loadState();
  if (st.current?.id === id && st.current.base) return st.current.base;
  return revParse(`jf/${id}-base`) ?? revParse("HEAD~1") ?? revParse("HEAD");
}

// ---------- 范围（scope.json） ----------
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      re += `(?:${glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")).join("|")})`;
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
export function loadScope() {
  return JSON.parse(readText(SCOPE_FILE));
}
export function scopePatterns(id, scope = loadScope()) {
  const step = stepOf(id);
  return [...(scope.steps[step.id] ?? []), ...(scope.exceptions[step.phase] ?? [])];
}
export function protectedPatterns(scope = loadScope()) {
  return scope.protected ?? [];
}
export const matchAny = (file, patterns) => patterns.some((g) => globToRegExp(g).test(file));

// ---------- 文档片段提取（给审查包用） ----------
export function extractSection(doc, startRe, endRe) {
  const ls = readText(doc).split("\n");
  const s = ls.findIndex((l) => startRe.test(l));
  if (s < 0) return "";
  let e = s + 1;
  while (e < ls.length && !endRe.test(ls[e])) e++;
  return ls.slice(s, e).join("\n").trim();
}
export function taskSection(id) {
  const step = stepOf(id);
  if (step.phase === "refactor") return extractSection(TASKS_DOC, new RegExp(`^## ${step.id} `), /^## /);
  const row = readText(UI_DOC).split("\n").find((l) => l.startsWith(`| ${step.id} |`) && !/未开始|待审查|待人工|已验收/.test(l));
  return `UI_HANDOFF.md §七 ${step.id}：\n${row ?? "(未找到)"}`;
}

// ---------- 子进程 ----------
const WIN = process.platform === "win32";
const quoteWin = (a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
// npm 全局命令在 Windows 上是 .cmd，需经 cmd.exe 启动
export function runCmd(cmd, args, opts = {}) {
  const { input, capture = false, timeoutMs } = opts;
  const stdio = [input !== undefined ? "pipe" : "inherit", capture ? "pipe" : "inherit", capture ? "pipe" : "inherit"];
  const base = { cwd: opts.cwd ?? ROOT, input, stdio, encoding: "utf8", timeout: timeoutMs, maxBuffer: 512 * 1024 * 1024, env: { ...process.env, ...(opts.env ?? {}) } };
  const r =
    WIN && !/\.exe$/i.test(cmd) && cmd !== process.execPath && cmd !== "git"
      ? spawnSync("cmd.exe", ["/d", "/s", "/c", `"${[cmd, ...args].map(quoteWin).join(" ")}"`], { ...base, windowsVerbatimArguments: true })
      : spawnSync(cmd, args, base);
  return { code: r.status ?? (r.error ? 127 : 1), out: r.stdout ?? "", err: r.stderr ?? "", error: r.error };
}
export const hasCmd = (cmd) => runCmd(WIN ? "where" : "which", [cmd], { capture: true }).code === 0;
export const pythonCmd = () => (hasCmd("python") ? "python" : "python3");
export const node = (args, opts = {}) => runCmd(process.execPath, args, opts);
