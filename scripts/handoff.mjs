#!/usr/bin/env node
// handoff.mjs — 交接流程编排：把「开会话、贴提示词、导出 diff、找审查、改进度表、打标签」变成命令。
//
//   node scripts/handoff.mjs doctor [--agents]            环境与基线检查（取代 FIRST_PROMPT）
//   node scripts/handoff.mjs status                       进度与下一步
//   node scripts/handoff.mjs start <ID>                   门禁检查 → 进行中 → 基线标签 → 改动前截图 → 打印开场方式
//   node scripts/handoff.mjs exec <ID> [--ops 1,7]        无人值守执行（T：codex exec；U：agy -p，实验性）
//   node scripts/handoff.mjs finish <ID> [--fresh-review] 完整验收 → diff 与审查包 → 自动审查 → 放行或生成修复清单
//                                                         （第二轮起只审上一轮问题与修复 diff；--fresh-review 强制从头审）
//   node scripts/handoff.mjs fix <ID> [--exec] [--milestone M2]   按修复清单修复
//   node scripts/handoff.mjs accept <ID> [--force "理由"] 手动放行（通常由 finish 自动完成）
//   node scripts/handoff.mjs legacy <ID>                  把各轮审查的一般 / 建议问题补记进遗留问题（已有的跳过）
//   node scripts/handoff.mjs milestone <M1..M4> [--url <preview>] [--only-failed]   里程碑：先跑自动项，再逐条问人工项
//   node scripts/handoff.mjs serve [--port 8080]          局域网静态服务，供真机访问 web/
//   node scripts/handoff.mjs run [--until <ID>] [--max-fix 2]      连续推进，遇到里程碑 / 失败 / 视觉阶段时停下
//
// 通用选项：--executor codex|agy  --reviewer codex|agy  --model <名>  --effort low|medium|high  --browsers chromium,firefox,webkit
import { copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync, readdirSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import {
  MILESTONES, ROOT, STATUS, STEPS, TASKS_DOC, UI_DOC, abs, appendLegacyIssues, atLeast, extractSection, git, gitTry,
  hasCmd, isAccepted, isClean, lines, loadState, node, nextStep, pythonCmd, readProgress, readText, relFromRoot,
  resolveBase, revParse, runCmd, saveState, setProgress, stepDir, stepIndex, stepOf, taskSection, writeText,
} from "./lib/handoff-lib.mjs";

// ---------------- 参数 ----------------
const [cmd = "status", ...rest] = process.argv.slice(2);
const pos = [];
const opts = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) {
    const k = rest[i].slice(2);
    if (rest[i + 1] !== undefined && !rest[i + 1].startsWith("--")) opts[k] = rest[++i];
    else opts[k] = true;
  } else pos.push(rest[i]);
}
const say = (...a) => console.log(...a);
const die = (m) => {
  console.error(`\n✖ ${m}`);
  process.exit(1);
};
const hr = (t) => say(`\n== ${t} ${"=".repeat(Math.max(0, 60 - t.length))}`);
const rel = (p) => relFromRoot(p);
const today = () => new Date().toISOString().slice(0, 10);

function needStep(id) {
  const s = stepOf(id ?? "");
  if (!s) die(`请给出步骤编号（T1–T11 / U1–U7），收到：${id ?? "(空)"}`);
  return s;
}
function commitDocs(message, files = [TASKS_DOC, UI_DOC, "docs/refactor/MILESTONES.md"]) {
  const existing = files.filter((f) => existsSync(abs(f)));
  if (!existing.length) return false;
  git(["add", "--", ...existing]);
  if (gitTry(["diff", "--cached", "--quiet"]).code === 0) return false;
  git(["commit", "-q", "-m", message]);
  return true;
}
const lastTaskCommit = (base) =>
  lines(gitTry(["log", "--format=%h %s", `${base}..HEAD`]).out).find((l) => !l.includes(" chore(handoff)"))?.split(" ")[0] ?? "";
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};
// ---------------- 代执行方提交 ----------------
// Codex 的 workspace-write 沙箱里 .git 只读，执行方无法 git add / commit。
// 执行方只把改动留在工作区；handoff 在沙箱外按约定格式代为提交（exec / fix --exec 结束后，以及 finish 开头）。
function stepTitle(step) {
  const sec = taskSection(step.id);
  if (step.phase === "refactor") return (sec.split("\n")[0] ?? "").replace(/^## \S+\s*/, "").split(/[（(·]/)[0].trim() || "执行";
  return (sec.split("\n")[1] ?? "").split("|")[2]?.trim() || "执行";
}
function workMessage(id) {
  const step = stepOf(id);
  const st = loadState();
  const base = resolveBase(id);
  const noteFile = path.join(stepDir(id), "commit-msg.txt");
  const note = existsSync(noteFile) ? lines(readFileSync(noteFile, "utf8"))[0]?.trim().slice(0, 80) : "";
  rmSync(noteFile, { force: true });
  // 里程碑失败后的修复：基线是修复开始时的 HEAD，之前的提交都不在 base..HEAD 里，但仍是修复，不是首次提交
  if (!lastTaskCommit(base) && st.current?.mode !== "milestone-fix") return `${step.id}: ${note || stepTitle(step)}`;
  const n = lines(gitTry(["log", "--format=%s", `${base}..HEAD`]).out).filter((s) => s.startsWith(`${step.id}-fix:`)).length + 1;
  const what = st.current?.mode === "milestone-fix" ? `${st.current.milestone} 失败项修复` : `第 ${n} 轮修复`;
  return `${step.id}-fix: ${note || what}`;
}
function commitWork(id, message = null) {
  if (isClean()) return null;
  git(["add", "-A"]);
  if (gitTry(["diff", "--cached", "--quiet"]).code === 0) return null;
  const msg = message ?? workMessage(id);
  git(["commit", "-q", "-m", msg]);
  say(`已代执行方提交：${revParse("HEAD").slice(0, 8)} ${msg}`);
  return msg;
}

const skillBody = (name) => readText(`.agents/skills/${name}/SKILL.md`).replace(/^---[\s\S]*?---\n/, "").trim();
const executorOf = (step) => opts.executor ?? (step.phase === "ui" ? "agy" : "codex");

// ---------------- doctor ----------------
async function doctor() {
  const rows = [];
  const check = (label, ok, detail = "", fix = "") => rows.push({ label, ok, detail, fix });
  const insideGit = gitTry(["rev-parse", "--is-inside-work-tree"]).code === 0;
  check("git 仓库", insideGit, "", "在仓库根运行 handoff\\setup.ps1");
  check("工作区干净", isClean(), lines(gitTry(["status", "--porcelain"]).out).slice(0, 5).join("; "), "提交或 git restore 未完成的改动");
  check("tag pre-refactor", !!revParse("pre-refactor"), "", "git tag pre-refactor <原始版本提交>");
  check("当前分支", true, gitTry(["branch", "--show-current"]).out.trim());
  const major = Number(process.versions.node.split(".")[0]);
  check("Node ≥ 20", major >= 20, process.versions.node, "winget install OpenJS.NodeJS.LTS");
  const pkg = readJson(abs("package.json")) ?? {};
  check('package.json type="module"、private=true', pkg.type === "module" && pkg.private === true, `type=${pkg.type} private=${pkg.private}`, "npm pkg set type=module; npm pkg set private=true --json");
  let pw = null;
  try {
    pw = await import("playwright");
    check("playwright 可导入", true);
  } catch (e) {
    check("playwright 可导入", false, e.message.split("\n")[0], "npm i -D playwright");
  }
  if (pw) {
    for (const b of ["chromium", "firefox", "webkit"]) {
      let p = "";
      try {
        p = pw[b].executablePath();
      } catch {}
      check(`Playwright 浏览器 ${b}`, !!p && existsSync(p), "", `npx playwright install ${b}`);
    }
  }
  const files = [
    "AGENTS.md", ".gitattributes", "docs/refactor/HANDOFF.md", TASKS_DOC, UI_DOC, "docs/refactor/UI_RULES.md",
    "docs/refactor/SECOND_REVIEW.md", "docs/refactor/scope.json", "docs/refactor/review.schema.json",
    "scripts/verify.mjs", "scripts/agent-guard.mjs", ".codex/config.toml", ".codex/hooks.json", ".agents/hooks.json",
    ".agents/skills/jf-task/SKILL.md", ".agents/skills/jf-fix/SKILL.md", ".agents/skills/jf-ui-step/SKILL.md", ".agents/skills/jf-review/SKILL.md",
  ];
  const missing = files.filter((f) => !existsSync(abs(f)));
  check("交接文件齐全", !missing.length, missing.join(", "), "重新运行 handoff\\setup.ps1");
  const gi = existsSync(abs(".gitignore")) ? readText(".gitignore") : "";
  check(".gitignore 含 node_modules/、.handoff/、__pycache__/", /^node_modules\/?$/m.test(gi) && /^\.handoff\/?$/m.test(gi) && /^__pycache__\/?$/m.test(gi), "", "在 .gitignore 末尾加这三行（或运行 handoff\\update.ps1）");
  const prog = readProgress();
  if (prog.get("T1")?.status === STATUS.todo) {
    const at = (f, from, to) => (existsSync(abs(f)) ? readText(f).split("\n").slice(from - 1, to).join("\n") : "");
    const a = at("web/js/app.js", 536, 543);
    const d = at("web/js/demo-repertoire.js", 176, 177);
    check("版本核对 app.js:536-543", a.includes('midi.on("noteon"') && a.includes('midi.on("pedal"'), "", "手里的代码与二审读的不是同一版，先停下核对");
    check("版本核对 demo-repertoire.js:176-177", /d2\s*>=\s*64/.test(d), "", "同上");
  }
  check("Python 3（T1 资产脚本）", hasCmd("python") || hasCmd("python3"), "", "winget install Python.Python.3.12");
  check("ffmpeg（T1 转码）", hasCmd("ffmpeg"), "", "winget install Gyan.FFmpeg");
  const codex = hasCmd("codex");
  check("Codex CLI", codex, codex ? runCmd("codex", ["--version"], { capture: true }).out.trim() : "", "npm i -g @openai/codex，然后 codex login（选 ChatGPT 账号）");
  check("未设置 OPENAI_API_KEY", !process.env.OPENAI_API_KEY, process.env.OPENAI_API_KEY ? "已设置：Codex 会改走 API 计费" : "", "删除该环境变量");
  const agy = hasCmd("agy");
  rows.push({ label: "Antigravity CLI agy（可选：跨模型审查 / 无人值守视觉步骤）", ok: agy ? true : null, detail: agy ? "已安装" : "未安装" });

  if (opts.agents && codex) {
    const out = path.join(stepDir("doctor"), "codex-quiz.txt");
    const expectNext = (nextStep(prog)?.id ?? "").toUpperCase();
    runCmd("codex", ["exec", "--sandbox", "read-only", "--ephemeral", "-o", out, "-"], {
      capture: true,
      input: "只读，不要修改任何文件。只输出一行：BLACK_H=<AGENTS.md 第 3 节红线 7 中 BLACK_H 的值> NEXT=<docs/refactor/TASKS_REFACTOR.md 进度表中第一个状态不是「已验收」开头的 Task 编号>",
    });
    const ans = existsSync(out) ? readFileSync(out, "utf8").trim() : "";
    check("Codex 读到 AGENTS.md 与进度表", ans.includes("0.63") && ans.toUpperCase().includes(`NEXT=${expectNext}`), ans.slice(0, 80), "在仓库根启动；确认项目已信任（首次运行 codex 时选择 Trust）");
  }

  hr("doctor");
  for (const r of rows) say(`${r.ok === true ? "通过  " : r.ok === false ? "不通过" : "提示  "}  ${r.label}${r.detail ? `  ${r.detail}` : ""}${r.ok === false && r.fix ? `\n        → ${r.fix}` : ""}`);
  const bad = rows.filter((r) => r.ok === false);
  say(bad.length ? `\n${bad.length} 项不通过。` : "\n全部通过。下一步：node scripts/handoff.mjs run（或 start T1）");
  say("提醒：.codex/ 的配置与钩子只在「已信任」的项目生效；第一次在仓库根运行 codex 时选择信任，并在 /hooks 中信任 jf-guard 钩子。");
  if (bad.length) process.exitCode = 1;
}

// ---------------- status ----------------
function status() {
  const prog = readProgress();
  const st = loadState();
  hr("进度");
  for (const s of STEPS) {
    const p = prog.get(s.id);
    const mark = st.current?.id === s.id ? "▶" : " ";
    say(`${mark} ${s.id.padEnd(4)} ${(p?.status ?? "?").padEnd(14)} ${p?.commit ?? ""}${s.milestone && s.gate !== "mid" ? `  [${s.milestone}]` : ""}`);
  }
  const nx = nextStep(prog);
  hr("下一步");
  if (!nx) return say("全部步骤已验收。");
  const ps = prog.get(nx.id)?.status;
  if (ps === STATUS.manual) say(`${nx.id} 待人工：node scripts/handoff.mjs milestone ${nx.milestone}`);
  else if (st.current?.id === nx.id) say(`${nx.id} 进行中：执行完后运行 node scripts/handoff.mjs finish ${nx.id}`);
  else say(`node scripts/handoff.mjs start ${nx.id}`);
}

// ---------------- start ----------------
function start(id) {
  const step = needStep(id);
  id = step.id;
  const prog = readProgress();
  const st = loadState();
  if (st.current && st.current.id !== id) die(`当前步骤 ${st.current.id} 还没完成（status 查看）。`);
  for (const s of STEPS.slice(0, stepIndex(id))) {
    if (!isAccepted(prog.get(s.id)?.status)) die(`${s.id} 尚未验收（${prog.get(s.id)?.status}）。验收失败不得进入下一个步骤。`);
  }
  if (isAccepted(prog.get(id)?.status)) die(`${id} 已验收。`);
  if (!isClean()) die("工作区有未提交的改动，先提交或还原。");
  const ex = executorOf(step);
  setProgress(id, { status: STATUS.doing, executor: ex === "codex" ? "Codex" : "Antigravity" });
  commitDocs(`chore(handoff): ${id} 开始`);
  let base = revParse(`jf/${id}-base`);
  if (!base) {
    base = revParse("HEAD");
    git(["tag", `jf/${id}-base`, base]);
  }
  st.current = { id, base, startedAt: new Date().toISOString(), executor: ex, allowScope: [], fixRounds: 0 };
  saveState(st);
  const dir = stepDir(id);
  if (atLeast(id, "T3") && existsSync(abs("scripts/smoke.mjs"))) {
    say("生成改动前截图…");
    const r = node(["scripts/smoke.mjs", "--screens", path.join(dir, "screens", "before")], { capture: true, timeoutMs: 15 * 60_000 });
    say(r.code === 0 ? `  已保存到 ${rel(path.join(dir, "screens", "before"))}` : `  ⚠ 基线 smoke 未全绿（退出码 ${r.code}），截图可能不完整。\n${lines(r.out + r.err).slice(-15).join("\n")}`);
  }
  hr(`${id} 已开始（基线 ${base.slice(0, 8)}）`);
  if (step.phase === "refactor") {
    say(`无人值守：node scripts/handoff.mjs exec ${id}${step.id === "T2" || step.id === "T7" || step.id === "T8" ? "   （大 Task 可分次：--ops 1,7 再 --ops 2-6）" : ""}`);
    say(`交互：在仓库根运行 codex（推理强度 ${step.effort}），输入  $jf-task ${id}`);
  } else {
    say(`交互（推荐）：在 Antigravity 中打开仓库根，输入  /jf-ui-step ${id}`);
    say(`无人值守（实验性）：node scripts/handoff.mjs exec ${id} --executor agy`);
  }
  say(`执行方结束后（改动留在工作区即可，handoff 会代为提交）：node scripts/handoff.mjs finish ${id}`);
}

// ---------------- exec / fix（无人值守执行方） ----------------
function runExecutor(id, { skill, extra = "", outName, effort: effortDefault }) {
  const step = stepOf(id);
  const ex = executorOf(step);
  const effort = opts.effort ?? effortDefault ?? step.effort;
  const dir = stepDir(id);
  const outFile = path.join(dir, outName);
  const prompt = `${extra}\n这是非交互运行：不要等待确认。下面是技能 ${skill}（.agents/skills/${skill}/SKILL.md）的全文，照做。\n\n${skillBody(skill)}`;
  writeFileSync(path.join(dir, `${outName}.prompt.md`), prompt, "utf8");
  let r;
  if (ex === "codex") {
    if (!hasCmd("codex")) die("找不到 codex。npm i -g @openai/codex 后 codex login。");
    const args = ["exec", "--sandbox", "workspace-write", "-c", `model_reasoning_effort=${effort}`, "-o", outFile];
    if (opts.model) args.push("-m", opts.model);
    r = runCmd("codex", [...args, "-"], { input: prompt });
  } else {
    if (!hasCmd("agy")) die("找不到 agy（Antigravity CLI）。视觉步骤请在 Antigravity 应用中交互执行。");
    const args = ["-p", `读取 ${rel(path.join(dir, `${outName}.prompt.md`))} 并完全按其中的指令执行。`, "--mode", "auto", "--effort", effort, "--output-format", "text"];
    if (opts.model) args.push("--model", opts.model);
    r = runCmd("agy", args, { capture: true });
    writeFileSync(outFile, r.out, "utf8");
    say(lines(r.out).slice(-30).join("\n"));
  }
  if (r.code !== 0) die(`执行方退出码 ${r.code}。额度不足或中断时，稍后重跑同一命令；会话记录见 ${rel(dir)}。改动仍在工作区，未提交。`);
  say(`\n执行方汇报：${rel(outFile)}`);
}

function execStep(id) {
  const step = needStep(id);
  const st = loadState();
  if (st.current?.id !== step.id) die(`先运行 node scripts/handoff.mjs start ${step.id}`);
  const ops = opts.ops && opts.ops !== true ? String(opts.ops) : "";
  runExecutor(step.id, {
    skill: step.phase === "ui" ? "jf-ui-step" : "jf-task",
    extra: `执行 ${step.id}${ops ? `，本次只做操作 ${ops}` : ""}。`,
    outName: ops ? `executor-ops-${ops.replace(/[^\w-]/g, "_")}.md` : "executor.md",
  });
  if (ops) commitWork(step.id, `${step.id}-part${(st.current.opsDone ?? []).length + 1}: 操作 ${ops}`);
  else commitWork(step.id);
  if (ops) {
    st.current.opsDone = [...(st.current.opsDone ?? []), ops];
    saveState(st);
    setProgress(step.id, { status: `进行中（完成 ${st.current.opsDone.join("、")}）` });
    commitDocs(`chore(handoff): ${step.id} 完成操作 ${ops}`);
  }
}

function fix(id) {
  const step = needStep(id);
  id = step.id;
  const st = loadState();
  if (opts.milestone && !st.current) {
    st.current = { id, base: revParse("HEAD"), startedAt: new Date().toISOString(), executor: executorOf(step), allowScope: [], fixRounds: 0, mode: "milestone-fix", milestone: opts.milestone };
    saveState(st);
  }
  if (st.current?.id !== id) die(`当前步骤是 ${st.current?.id ?? "(无)"}。里程碑失败的修复请加 --milestone Mx。`);
  const req = path.join(stepDir(id), "fix-request.md");
  if (!existsSync(req)) die(`没有修复清单 ${rel(req)}。先运行 finish ${id} 或 milestone。`);
  if (!opts.exec) {
    say(`交互修复：在 ${step.phase === "ui" ? "Antigravity" : "codex（推理强度 medium 即可）"} 中输入  ${step.phase === "ui" ? "/" : "$"}jf-fix ${id}`);
    say(`无人值守：node scripts/handoff.mjs fix ${id} --exec`);
    say(`修完后：node scripts/handoff.mjs finish ${id}`);
    return;
  }
  st.current.fixRounds = (st.current.fixRounds ?? 0) + 1;
  saveState(st);
  // 修复只针对清单里的几条问题，不需要高推理强度；高强度反而容易顺带加固、扩大改动
  runExecutor(id, { skill: "jf-fix", extra: `修复 ${id}。问题清单在 ${rel(req)}，全文如下：\n\n${readFileSync(req, "utf8")}`, outName: `fix-${st.current.fixRounds}.md`, effort: "medium" });
  commitWork(id);
}

// ---------------- finish ----------------
function buildAssets(dir) {
  const py = pythonCmd();
  const results = [];
  for (const s of ["scripts/build_steinway_samples.py", "scripts/fetch_demo_midis.py", "scripts/build_sample_manifest.py"]) {
    if (!existsSync(abs(s))) {
      results.push({ key: "T1-assets", label: s, status: "FAIL", detail: `${s} 不存在` });
      continue;
    }
    say(`运行 ${s}（下载与转码可能需要较长时间）…`);
    const r = runCmd(py, [s]);
    results.push({ key: "T1-assets", label: s, status: r.code === 0 ? "PASS" : "FAIL", detail: r.code === 0 ? "" : `退出码 ${r.code}` });
    if (r.code !== 0) return results;
  }
  if (existsSync(abs("scripts/check_samples.py"))) {
    const r = runCmd(py, ["scripts/check_samples.py", "--audition", path.join(dir, "audition.wav")], { capture: true });
    writeFileSync(path.join(dir, "check_samples.txt"), r.out + r.err, "utf8");
    results.push({ key: "T1-check", label: "check_samples.py（削波 / 前导静音 / 尾韵 / 响度）", status: r.code === 0 ? "PASS" : "FAIL", detail: lines(r.out + r.err).slice(-20).join("\n") });
  } else results.push({ key: "T1-check", label: "check_samples.py", status: "FAIL", detail: "scripts/check_samples.py 不存在（T1 操作 6）" });
  git(["add", "--", "web/assets"]);
  if (gitTry(["diff", "--cached", "--quiet"]).code !== 0) git(["commit", "-q", "-m", "T1-assets: 脚本生成的采样、示范 MIDI 与清单"]);
  return results;
}

// 交接门禁与钩子配置：执行代理改不了（钩子 + S1），只会由 chore(handoff) 提交更新，不进审查 diff
const DIFF_EXCLUDES = [
  "web/assets", "package-lock.json", ".agents", ".codex", "AGENTS.md", "scripts/verify.mjs", "scripts/handoff.mjs",
  "scripts/agent-guard.mjs", "scripts/lib", "docs/refactor/scope.json", "docs/refactor/review.schema.json",
].map((p) => `:(exclude)${p}`);

// ---------------- 审查轮次 ----------------
// 第二轮起审查方只看「上一轮的严重问题是否解决」与「本轮修复 diff 是否引入倒退」，
// 既有代码里的新发现最多记一般，避免每轮换一个审查方挑出一批新问题、修复永不收敛。
const NO_TRIGGER = /^\s*(无|none|n\/a|不适用|-|—)?\s*$|^\s*无[（(，,。]/i;
const blockingOf = (review) => [
  ...(review?.previous ?? []).filter((p) => !p.resolved).map((p) => ({ kind: "上一轮未解决", detail: p.detail, note: p.note })),
  ...(review?.issues ?? []).filter((i) => i.severity === "严重").map((i) => ({ kind: "严重", ...i })),
];
function previousReview(id, dir, base) {
  const f = path.join(dir, "review.json");
  const review = readJson(f);
  if (!review || !Array.isArray(review.issues)) return null;
  let head = review._head ?? "";
  if (!head) {
    // 旧版 handoff 写的审查结果没有记录 HEAD：取审查时间之前的最后一个提交
    const t = Math.floor(statSync(f).mtimeMs / 1000);
    head = gitTry(["rev-list", "-1", `--before=${t}`, "HEAD"]).out.trim();
  }
  if (!head) return null;
  if (gitTry(["merge-base", "--is-ancestor", head, "HEAD"]).code !== 0) return null;
  if (gitTry(["merge-base", "--is-ancestor", base, head]).code !== 0) return null; // 不是本次基线之后的审查
  return { review, head, round: review._round ?? 1 };
}
function normalizeReview(review, prev) {
  review.previous ??= [];
  for (const i of review.issues) {
    i.origin ??= prev ? "既有代码" : "首轮";
    if (i.severity !== "严重") continue;
    const noTrigger = NO_TRIGGER.test(i.trigger ?? "");
    if (noTrigger || (prev && i.origin === "既有代码")) {
      i.severity = "一般";
      i.downgraded = noTrigger ? "无触发条件" : "修复轮中的既有代码问题";
    }
  }
  review.verdict = blockingOf(review).length ? "fix_required" : "pass";
  return review;
}

function buildBundle(id, base, dir, verify, prev = null) {
  const step = stepOf(id);
  const diffFile = path.join(dir, `${id}.diff`);
  gitTry(["diff", "--no-renames", "-D", base, "HEAD", `--output=${diffFile}`, "--", ".", ...DIFF_EXCLUDES]);
  const fixDiffFile = path.join(dir, `${id}.fix.diff`);
  if (prev) gitTry(["diff", "--no-renames", "-D", prev.head, "HEAD", `--output=${fixDiffFile}`, "--", ".", ...DIFF_EXCLUDES]);
  const assetStat = gitTry(["diff", "--stat", base, "HEAD", "--", "web/assets"]).out.trim();
  const commits = gitTry(["log", "--format=%h %s", `${base}..HEAD`]).out.trim();
  const files = gitTry(["diff", "--name-status", "--no-renames", base, "HEAD"]).out.trim();
  const diff = existsSync(diffFile) ? readFileSync(diffFile, "utf8") : "";
  const LIMIT = 300_000;
  const executorReports = readdirSync(dir).filter((f) => /^(executor.*|fix-\d+)\.md$/.test(f)).map((f) => `### ${f}\n\n${readFileSync(path.join(dir, f), "utf8").trim()}`);
  const shots = ["before", "after"].map((k) => path.join(dir, "screens", k)).filter((p) => existsSync(p)).map((p) => `- ${rel(p)}: ${readdirSync(p).join(", ")}`);
  const parts = [
    `# 审查包 ${id}`,
    `基线 ${base.slice(0, 8)} → HEAD ${revParse("HEAD").slice(0, 8)}（${today()} 由 handoff 生成）`,
    `## 提交\n\n\`\`\`\n${commits}\n\`\`\``,
    `## 本步骤要求\n\n${taskSection(id)}`,
    `## 架构红线（AGENTS.md §3）\n\n${extractSection("AGENTS.md", /^## 3\./, /^## 4\./)}`,
    step.phase === "ui" ? `## UI 红线契约与性能预算\n\n${extractSection(UI_DOC, /^## 一、/, /^## 二、/)}\n\n${extractSection(UI_DOC, /^### 4\.11/, /^---/)}` : "",
    `## 允许改动范围（docs/refactor/scope.json）\n\n${readText("docs/refactor/scope.json").includes(`"${id}"`) ? JSON.stringify(JSON.parse(readText("docs/refactor/scope.json")).steps[id]) : ""}`,
    `## 自动化验收（scripts/verify.mjs，handoff 在沙箱外运行）\n\n${verify.results.map((r) => `- ${r.status} ${r.key} ${r.label}${r.status === "FAIL" || r.status === "WARN" ? `\n\n  \`\`\`\n${r.detail.split("\n").slice(0, 40).join("\n")}\n  \`\`\`` : ""}`).join("\n")}`,
    `## 改动文件\n\n\`\`\`\n${files}\n\`\`\`${assetStat ? `\n\n资产（二进制，只列统计）：\n\`\`\`\n${assetStat}\n\`\`\`` : ""}`,
    `## 执行方汇报\n\n${executorReports.join("\n\n") || "（交互模式执行，未捕获汇报）"}`,
    shots.length ? `## 截图\n\n${shots.join("\n")}` : "",
  ];
  if (prev) {
    const fixDiff = existsSync(fixDiffFile) ? readFileSync(fixDiffFile, "utf8") : "";
    const prevBlocking = blockingOf(prev.review);
    const fixCommits = gitTry(["log", "--format=%h %s", `${prev.head}..HEAD`]).out.trim();
    parts.push(
      `## 上一轮审查（第 ${prev.round} 轮，审查时 HEAD ${prev.head.slice(0, 8)}）\n\n这是第 ${prev.round + 1} 轮审查，按技能「修复轮」一节的规则审查。上一轮阻止放行的问题：\n\n${prevBlocking.map((b, k) => `${k + 1}. [${b.kind}${b.category ? `·${b.category}` : ""}] ${b.file ? `${b.file}：` : ""}${b.detail}${b.trigger ? `\n   - 触发条件：${b.trigger}` : ""}`).join("\n") || "（无）"}`,
      `## 本轮修复提交\n\n\`\`\`\n${fixCommits || "（无）"}\n\`\`\``,
      `## 本轮修复 diff（${prev.head.slice(0, 8)} → HEAD）\n\n${fixDiff.length > LIMIT ? `（共 ${fixDiff.length} 字符，以下截断；完整内容在 ${rel(fixDiffFile)}）\n\n` : ""}\`\`\`diff\n${fixDiff.slice(0, LIMIT)}\n\`\`\`\n\n整个步骤的完整 diff 在 ${rel(diffFile)}（${diff.length} 字符），只在需要上下文时只读打开。`,
    );
  } else {
    parts.push(`## diff（已省略删除文件的内容、web/assets 与交接门禁文件）\n\n${diff.length > LIMIT ? `（diff 共 ${diff.length} 字符，以下截断；完整内容在 ${rel(diffFile)}，可以只读打开）\n\n` : ""}\`\`\`diff\n${diff.slice(0, LIMIT)}\n\`\`\``);
  }
  const filled = parts.filter(Boolean);
  const bundle = path.join(dir, "bundle.md");
  writeFileSync(bundle, filled.join("\n\n"), "utf8");
  return bundle;
}

function runReview(id, dir, bundlePath, prev = null) {
  const reviewer = opts.reviewer ?? "codex";
  const out = path.join(dir, "review.raw.json");
  rmSync(out, { force: true });
  const prompt = `${skillBody("jf-review")}\n\n---\n\n${readFileSync(bundlePath, "utf8")}`;
  say(`自动审查（${reviewer}，只读）…`);
  let ok = false;
  if (reviewer === "agy" && hasCmd("agy")) {
    const pf = path.join(dir, "review-prompt.md");
    writeFileSync(pf, prompt, "utf8");
    const r = runCmd("agy", ["-p", `你是只读审查方。读取 ${rel(pf)}，严格按其中要求审查，只输出 JSON。不要修改任何文件。`, "--output-format", "json", "--json-schema", "docs/refactor/review.schema.json"], { capture: true });
    try {
      const env = JSON.parse(r.out);
      const so = env.structured_output ?? env.result ?? env;
      if (so && Array.isArray(so.issues)) {
        writeFileSync(out, JSON.stringify(so, null, 2), "utf8");
        ok = true;
      }
    } catch {}
    if (!ok) say("  ⚠ agy 审查没有返回可解析的 JSON，改用 codex。");
  }
  if (!ok) {
    if (!hasCmd("codex")) die("找不到 codex，无法自动审查。可用 --skip-review 并让人工审查 bundle.md。");
    const r = runCmd("codex", ["exec", "--sandbox", "read-only", "--ephemeral", "--output-schema", "docs/refactor/review.schema.json", "-o", out, "-"], { input: prompt, capture: true });
    if (r.code !== 0) die(`审查方退出码 ${r.code}：${lines(r.err).slice(-5).join(" / ")}`);
  }
  const raw = readJson(out);
  if (!raw || !Array.isArray(raw.issues)) die(`审查结果无法解析：${rel(out)}`);
  const review = normalizeReview(raw, prev);
  review._round = (prev?.round ?? 0) + 1;
  review._head = revParse("HEAD");
  review._reviewer = reviewer;
  const final = path.join(dir, "review.json");
  if (existsSync(final)) {
    // 归档名带轮次和 HEAD，里程碑修复等新一轮次不会覆盖之前的归档
    const old = readJson(final) ?? {};
    copyFileSync(final, path.join(dir, `review-${old._round ?? prev?.round ?? 0}-${String(old._head ?? "old").slice(0, 8)}.json`));
  }
  writeFileSync(final, JSON.stringify(review, null, 2), "utf8");
  const md = [
    `# ${id} 审查结果（${reviewer}，第 ${review._round} 轮）`,
    `结论：${review.verdict}`,
    review.summary,
    ...(review.previous.length ? ["## 上一轮问题", ...review.previous.map((p) => `- ${p.resolved ? "已解决" : "**未解决**"}：${p.detail}${p.note ? `（${p.note}）` : ""}`), "## 本轮"] : []),
    ...review.issues.map((i) => `- **${i.severity}**${i.downgraded ? `（由严重降级：${i.downgraded}）` : ""} [${i.category}·${i.origin}] ${i.file}：${i.detail}\n  - 触发条件：${i.trigger || "无"}\n  - 修复方向：${i.fix}`),
  ].join("\n\n");
  writeFileSync(path.join(dir, "review.md"), md, "utf8");
  say(md);
  return review;
}

function writeFixRequest(id, { verify, review, milestone } = {}) {
  const dir = stepDir(id);
  const must = [];
  if (verify) for (const r of verify.results.filter((r) => r.status === "FAIL")) must.push(`- [自动化 ${r.key}] ${r.label}\n\n  \`\`\`\n${r.detail.split("\n").slice(0, 60).join("\n")}\n  \`\`\``);
  if (review) {
    for (const b of blockingOf(review)) {
      if (b.kind === "上一轮未解决") must.push(`- [审查·上一轮未解决] ${b.detail}${b.note ? `\n  - 审查方说明：${b.note}` : ""}`);
      else must.push(`- [审查·严重·${b.category}] ${b.file}：${b.detail}\n  - 触发条件：${b.trigger}\n  - 修复方向：${b.fix}`);
    }
  }
  if (milestone) for (const m of milestone) must.push(`- [里程碑 ${m.ms}·${m.auto ? "自动项" : "真机"}] ${m.text}\n  - ${m.auto ? "输出" : "现象"}：${m.note || "（未填写）"}`);
  const nGeneral = review ? review.issues.filter((i) => i.severity !== "严重").length : 0;
  const text = [
    `# ${id} 修复清单（handoff ${today()} 生成）`,
    "只修下面列出的问题，每条用最小改动修到触发条件不再出现即可；不要顺带加固其他代码，不要为威胁模型以外的情况（见 AGENTS.md §5）加防御。修完下一轮审查只看这些问题是否解决、修复有没有引入倒退。",
    `## 必须修\n\n${must.join("\n\n") || "（无）"}`,
    nGeneral ? `另有 ${nGeneral} 条一般 / 建议问题，放行时会自动记入遗留问题，**本轮不要处理**。` : "",
  ].filter(Boolean).join("\n\n");
  writeFileSync(path.join(dir, "fix-request.md"), text, "utf8");
  return path.join(dir, "fix-request.md");
}

function finish(id) {
  const step = needStep(id);
  id = step.id;
  const st = loadState();
  if (st.current?.id !== id) die(`当前步骤是 ${st.current?.id ?? "(无)"}，不是 ${id}。`);
  if (opts["allow-scope"]) {
    st.current.allowScope = [...new Set([...(st.current.allowScope ?? []), ...String(opts["allow-scope"]).split(",")])];
    saveState(st);
  }
  const base = resolveBase(id);
  commitWork(id); // 交互会话里执行方无法提交（沙箱 .git 只读），这里代为提交
  if (!lastTaskCommit(base)) die(`基线 ${base.slice(0, 8)} 之后 ${id} 没有任何改动。执行方完成后再运行 finish。`);
  const dir = stepDir(id);
  const extra = id === "T1" && !opts["skip-assets"] ? buildAssets(dir) : []; // 含 M1 失败后的修复：脚本改了就要重新生成资产
  hr(`${id} 完整验收`);
  const vjson = path.join(dir, "verify.json");
  const args = ["scripts/verify.mjs", "--task", id, "--base", base, "--json", vjson, "--browsers", opts.browsers ?? "chromium"];
  if (atLeast(id, "T2")) args.push("--screens", path.join(dir, "screens", "after"));
  node(args);
  const verify = readJson(vjson) ?? die("verify.json 没有生成");
  verify.results.push(...extra);
  verify.ok = verify.ok && extra.every((r) => r.status !== "FAIL");
  writeFileSync(vjson, JSON.stringify(verify, null, 2), "utf8");
  const prev = opts["fresh-review"] ? null : previousReview(id, dir, base);
  const bundle = buildBundle(id, base, dir, verify, prev);
  say(`\n审查包：${rel(bundle)}${prev ? `（修复轮：第 ${prev.round + 1} 轮审查，只看上一轮问题与本轮修复 diff）` : ""}`);
  if (verify.ok && st.current.mode !== "milestone-fix") {
    setProgress(id, { status: STATUS.review, commit: lastTaskCommit(base) });
    commitDocs(`chore(handoff): ${id} 待审查`);
  }
  if (!verify.ok) {
    const req = writeFixRequest(id, { verify });
    say(`\n自动化验收未通过，跳过审查。修复清单：${rel(req)}\n→ node scripts/handoff.mjs fix ${id} --exec   （或交互：${step.phase === "ui" ? "/" : "$"}jf-fix ${id}）`);
    return "fix";
  }
  let review = null;
  if (opts["skip-review"]) say(`\n已跳过自动审查。人工审查 ${rel(bundle)} 后：node scripts/handoff.mjs accept ${id}`);
  else review = runReview(id, dir, bundle, prev);
  if (review && blockingOf(review).length) {
    const req = writeFixRequest(id, { verify, review });
    say(`\n审查发现严重问题。修复清单：${rel(req)}`);
    const maxRounds = 1 + Number(opts["max-fix"] ?? 2);
    if (review._round >= maxRounds) {
      say(`已经审查 ${review._round} 轮仍未放行。不要再让执行方接着修，先由人看 ${rel(path.join(dir, "review.md"))}：`);
      say(`  问题确实要修 → node scripts/handoff.mjs fix ${id} --exec`);
      say(`  问题不成立或可以留到以后 → node scripts/handoff.mjs accept ${id} --force "理由"（理由会记入遗留问题）`);
      return "stuck";
    }
    say(`→ node scripts/handoff.mjs fix ${id} --exec   （或交互：${step.phase === "ui" ? "/" : "$"}jf-fix ${id}）`);
    return "fix";
  }
  if (opts["skip-review"]) return "manual-review";
  return accept(id);
}

// ---------------- 遗留问题 ----------------
// 汇总本步骤所有轮次的审查（review.json 与归档的 review-N.json）里不阻止放行的问题，
// 按「文件 + 描述」去重，并跳过遗留问题里已经有的条目。只看最新一轮会漏掉前几轮的一般 / 建议问题。
function legacyFromReviews(id) {
  const dir = stepDir(id);
  const doc = readText(stepOf(id).phase === "ui" ? UI_DOC : TASKS_DOC);
  const reviews = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => /^review(-[\w-]+)?\.json$/.test(f))
    .map((f) => readJson(path.join(dir, f)))
    .filter((r) => r && Array.isArray(r.issues))
    .sort((a, b) => (a._round ?? 0) - (b._round ?? 0));
  const seen = new Set();
  const out = [];
  const add = (key, detail, text) => {
    if (seen.has(key) || doc.includes(detail)) return;
    seen.add(key);
    out.push(text);
  };
  for (const r of reviews) {
    const tag = r._round ? `第${r._round}轮` : "";
    for (const i of r.issues.filter((i) => i.severity !== "严重")) {
      add(`${i.file}|${i.detail}`, i.detail, `[${id} 审查${tag}·${i.severity}${i.downgraded ? `（${i.downgraded}，由严重降级）` : ""}] ${i.file}：${i.detail}（${i.fix}）`);
    }
    for (const p of (r.previous ?? []).filter((p) => p.resolved && /不成立/.test(p.note ?? ""))) {
      add(`|${p.detail}`, p.detail, `[${id} 审查·按威胁模型不修] ${p.detail}`);
    }
  }
  return out;
}
function legacy(id) {
  const step = needStep(id);
  const items = legacyFromReviews(step.id);
  if (!items.length) return say(`${step.id} 各轮审查的一般 / 建议问题都已在遗留问题中。`);
  appendLegacyIssues(step.id, items);
  commitDocs(`chore(handoff): ${step.id} 补记遗留问题`);
  say(`已补记 ${items.length} 条：\n${items.map((t) => `- ${t}`).join("\n")}`);
}

// ---------------- accept ----------------
function accept(id) {
  const step = needStep(id);
  id = step.id;
  const st = loadState();
  const dir = stepDir(id);
  const verify = readJson(path.join(dir, "verify.json"));
  const review = readJson(path.join(dir, "review.json"));
  const force = typeof opts.force === "string" ? opts.force : null;
  if (!force) {
    if (!verify?.ok) die(`${id} 自动化验收未通过（${rel(path.join(dir, "verify.json"))}）。确需放行请加 --force "理由"。`);
    if (blockingOf(review).length) die(`${id} 审查有严重问题。确需放行请加 --force "理由"。`);
  }
  const base = resolveBase(id);
  const legacy = legacyFromReviews(id);
  if (force) legacy.push(...blockingOf(review).map((b) => `[${id} 强制放行时未修的审查问题] ${b.file ? `${b.file}：` : ""}${b.detail}`));
  if (force) legacy.push(`[${id} 强制放行 ${today()}] ${force}`);
  appendLegacyIssues(id, legacy);
  const milestoneFix = st.current?.mode === "milestone-fix";
  let newStatus = null;
  if (!milestoneFix) {
    newStatus = step.gate === "mid" ? STATUS.done : step.gate === "deferred" ? STATUS.deferred : STATUS.manual;
    setProgress(id, { status: newStatus, commit: lastTaskCommit(base) });
  }
  commitDocs(`chore(handoff): ${id} ${newStatus ?? `${st.current?.milestone} 修复完成`}`);
  if (!milestoneFix) git(["tag", "-f", `jf/${id}-done`]);
  const ms = st.current?.milestone;
  st.current = null;
  saveState(st);
  hr(`${id} → ${newStatus ?? "修复已验收"}`);
  if (milestoneFix) say(`重新验收失败项：node scripts/handoff.mjs milestone ${ms} --only-failed`);
  else if (newStatus === STATUS.manual) say(`里程碑人工验收：node scripts/handoff.mjs milestone ${step.milestone}`);
  else say(`下一步：node scripts/handoff.mjs start ${nextStep()?.id ?? "(全部完成)"}`);
  return newStatus === STATUS.manual ? "manual" : "accepted";
}

// ---------------- serve ----------------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".mid": "audio/midi", ".pdf": "application/pdf", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8" };
function serve(port = Number(opts.port ?? 8080)) {
  const webRoot = abs("web");
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(webRoot, p);
    if (!f.startsWith(webRoot) || !existsSync(f) || !statSync(f).isFile()) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(f)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(readFileSync(f));
  });
  server.listen(port, "0.0.0.0");
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  say(`本地服务：http://localhost:${port}/`);
  for (const ip of ips) say(`真机访问（同一 Wi-Fi）：http://${ip}:${port}/`);
  say("注意：Service Worker 与「添加到主屏」需要 HTTPS，局域网 http 下不可测，放到 M3 的 Preview 部署上测。");
  return server;
}

// ---------------- milestone ----------------
const HUMAN = {
  M1: [{ k: "listen", task: "T1", text: "试听 .handoff/T1/audition.wav（C1/C4/C7 × pp/mf/ff）：无爆音、无截断，三层音量过渡自然" }],
  M2: [
    { k: "ios-first", task: "T5", text: "iPhone / iPad Safari：点启动层后首音即响" },
    { k: "ios-resume", task: "T5", text: "锁屏、来电（可用 FaceTime 音频代替）、切后台回来，首下按键即响" },
    { k: "ios-mem", task: "T5", text: "Safari Web Inspector → Timelines：精简档内存 < 120MB" },
    { k: "pedal-fast", task: "T4", text: "踩踏板快弹 25 音以上：听感无咔哒、无破音（削波与咔哒已由 audio-probe 客观检查，这里只确认听感）" },
    { k: "half-pedal", task: "T4", text: "半踏板 0 / 0.45 / 1.0 三档尾韵差异清晰（听感）" },
    { k: "demo-feel", task: "T6", text: "示范曲与手指同键、锁定踏板：真机手感正常" },
    { k: "seam", task: "T7", text: "白-白缝、黑-白缝按住轻晃：双音准确、不连击（桌面 zoom 与手机 dual88，真实手指）" },
    { k: "dual-vel", task: "T7", text: "一指双键两个音力度听感一致" },
  ],
  M3: [
    { k: "pwa-offline", task: "T11", text: "iPad Safari 添加到主屏后断网冷启动，pp/mf/ff 三层都能发声" },
    { k: "tempo", task: "T8", text: "播放 Ondine / La Campanella 时滚动、缩放、开关弹窗：节拍不漂（听感）" },
    { k: "tail", task: "T8", text: "暂停 / 拖进度 / 变速后无残音（听感；data-active 归 0 已由 smoke 检查）" },
    { k: "flicker", task: "T9", text: "高速分解和弦与八度：真机无闪烁、观感流畅" },
    { k: "devices", task: "T11", text: "iPhone 与 Android 横屏全链路：弹奏、踏板、试听、PDF、导出" },
    { k: "mac-safari", task: "T11", text: "macOS 真机 Safari 全链路（Playwright WebKit 只是近似）" },
  ],
};
function m4Items() {
  return readText(UI_DOC).split("\n").filter((l) => /^- \[ \] /.test(l)).map((l, i) => ({ k: `s6-${i + 1}`, task: "U7", text: l.replace(/^- \[ \] /, "") }));
}

async function milestone(M) {
  M = String(M ?? "").toUpperCase();
  const ms = MILESTONES[M] ?? die("里程碑编号为 M1–M4");
  const prog = readProgress();
  const st = loadState();
  for (const id of ms.closes) {
    const s = prog.get(id)?.status;
    if (s !== STATUS.manual && !isAccepted(s)) die(`${id} 还没到「待人工」（当前：${s}）。先完成 finish ${id}。`);
  }
  if (st.current) die(`步骤 ${st.current.id} 还在进行中，先完成它。`);
  const auto = [];
  const runAuto = (label, args) => {
    say(`\n[自动] ${label}`);
    const r = node(args, { capture: true, timeoutMs: 30 * 60_000 });
    auto.push({ label, ok: r.code === 0, note: r.code === 0 ? "" : lines(r.out + r.err).slice(-8).join(" / ") });
    say(r.code === 0 ? "  通过" : `  失败\n${lines(r.out + r.err).slice(-25).join("\n")}`);
  };
  const all = "chromium,firefox,webkit";
  let server = null;
  if (M === "M1") {
    const attr = existsSync(abs("web/assets/demos/ATTRIBUTION.txt")) ? readText("web/assets/demos/ATTRIBUTION.txt") : "";
    auto.push({ label: "ATTRIBUTION 含 ASAP 与 CC BY-NC-SA 4.0", ok: /ASAP/.test(attr) && /CC BY-NC-SA 4\.0/.test(attr) });
    const chk = path.join(stepDir("T1"), "check_samples.txt");
    auto.push({ label: "check_samples.py（finish T1 时运行）", ok: existsSync(chk) && readJson(path.join(stepDir("T1"), "verify.json"))?.results?.find((r) => r.key === "T1-check")?.status === "PASS" });
    if (!revParse("archive/personal-practice")) git(["branch", "archive/personal-practice", "pre-refactor"]);
    auto.push({ label: "归档分支 archive/personal-practice 指向 pre-refactor", ok: revParse("archive/personal-practice") === revParse("pre-refactor") });
    const wav = path.join(stepDir("T1"), "audition.wav");
    if (existsSync(wav)) runCmd(process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open", [wav], { capture: true });
  }
  if (M === "M2") {
    runAuto(`verify T7（${all}）`, ["scripts/verify.mjs", "--task", "T7", "--base", "HEAD", "--browsers", all]);
    if (existsSync(abs("scripts/smoke.mjs"))) runAuto("smoke：WebKit + iPhone 触屏模拟", ["scripts/smoke.mjs", "--browser", "webkit", "--device", "iphone"]);
    server = serve();
  }
  if (M === "M3") {
    runAuto(`verify T11（${all}，含离线项）`, ["scripts/verify.mjs", "--task", "T11", "--base", "HEAD", "--browsers", all]);
    let url = typeof opts.url === "string" ? opts.url : null;
    if (!url) {
      say("\nPreview 部署：推送分支让 Cloudflare Pages 自动构建预览，或 npx wrangler pages deploy web --branch preview。");
      url = (await ask("Preview 地址（直接回车跳过远程检查）：")).trim() || null;
    }
    if (url) {
      if (existsSync(abs("scripts/check-deploy.mjs"))) runAuto(`check-deploy ${url}（响应头 immutable / no-cache）`, ["scripts/check-deploy.mjs", "--url", url]);
      runAuto(`远程 smoke ${url}`, ["scripts/smoke.mjs", "--url", url]);
    } else auto.push({ label: "Preview 远程检查", ok: false, note: "未提供地址" });
  }
  if (M === "M4") {
    runAuto(`verify U7（${all}）`, ["scripts/verify.mjs", "--task", "U7", "--base", "HEAD", "--browsers", all]);
    server = serve();
  }

  let items = M === "M4" ? m4Items() : HUMAN[M];
  if (opts["only-failed"] && st.milestones?.[M]?.failed) items = items.filter((i) => st.milestones[M].failed.includes(i.k));
  hr(`${M} 人工项（${items.length} 项）`);
  say("逐条在真机上确认：y = 通过，n = 不通过（随后写一句现象），s = 本次跳过");
  const human = [];
  for (const it of items) {
    let a = "";
    while (!["y", "n", "s"].includes(a)) {
      a = (await ask(`\n□ ${it.text}\n  [y/n/s] `)).trim().toLowerCase();
      if (!a && rlClosed) a = "s"; // 输入已结束：本项记为跳过
    }
    const note = a === "n" ? (await ask("  现象：")).trim() : "";
    human.push({ ...it, result: a, note });
  }
  if (server) server.close();
  rl?.close();

  const n = (st.milestones?.[M]?.runs ?? 0) + 1;
  const mdPath = "docs/refactor/MILESTONES.md";
  const prev = existsSync(abs(mdPath)) ? readText(mdPath) : "# 里程碑验收记录\n\n> 由 `node scripts/handoff.mjs milestone` 追加，不要手改。\n";
  const rows = [
    ...auto.map((a) => `| 自动 | ${a.label} | ${a.ok ? "通过" : "不通过"} | ${(a.note ?? "").replace(/\|/g, "/").slice(0, 200)} |`),
    ...human.map((h) => `| 人工 | ${h.text} | ${{ y: "通过", n: "不通过", s: "跳过" }[h.result]} | ${h.note.replace(/\|/g, "/")} |`),
  ];
  writeText(mdPath, `${prev.trimEnd()}\n\n## ${M} · ${today()} · 第 ${n} 次\n\n| 方式 | 项 | 结果 | 备注 |\n|---|---|---|---|\n${rows.join("\n")}\n`);
  const autoFail = auto.filter((a) => !a.ok);
  const humanFail = human.filter((h) => h.result === "n");
  const skipped = human.filter((h) => h.result === "s");
  st.milestones = st.milestones ?? {};
  st.milestones[M] = { runs: n, failed: [...humanFail, ...skipped].map((h) => h.k) };
  if (!autoFail.length && !humanFail.length && !skipped.length) {
    for (const id of ms.closes) setProgress(id, { status: STATUS.done });
    commitDocs(`chore(handoff): ${M} 通过`);
    git(["tag", "-f", `jf/${M}-done`]);
    st.milestones[M].passed = true;
    saveState(st);
    hr(`${M} 通过`);
    if (M === "M1") say("推送归档分支（需要网络与凭据，确认后执行）：git push origin archive/personal-practice");
    say(`下一步：node scripts/handoff.mjs start ${nextStep()?.id ?? "(全部完成)"}`);
    return;
  }
  commitDocs(`chore(handoff): ${M} 第 ${n} 次验收记录`);
  saveState(st);
  hr(`${M} 未通过`);
  if (autoFail.length) say(`自动项失败：${autoFail.map((a) => a.label).join("；")}`);
  const byTask = {};
  for (const h of humanFail) (byTask[h.task] ??= []).push({ ms: M, text: h.text, note: h.note });
  for (const a of autoFail) (byTask[ms.closes[0]] ??= []).push({ ms: M, text: a.label, note: a.note, auto: true });
  for (const [task, list] of Object.entries(byTask)) {
    const req = writeFixRequest(task, { milestone: list });
    say(`- ${task}：${rel(req)}\n  → node scripts/handoff.mjs fix ${task} --milestone ${M} --exec，然后 finish ${task}`);
  }
  if (skipped.length) say(`跳过 ${skipped.length} 项，之后：node scripts/handoff.mjs milestone ${M} --only-failed`);
}

// 自带队列的逐行读取：交互输入与管道输入都可靠（readline/promises 在管道输入时会丢行）
let rl = null;
let rlClosed = false;
const queued = [];
const waiting = [];
async function ask(q) {
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin });
    rl.on("line", (l) => (waiting.length ? waiting.shift()(l) : queued.push(l)));
    rl.on("close", () => {
      rlClosed = true;
      while (waiting.length) waiting.shift()("");
    });
  }
  process.stdout.write(q);
  if (queued.length) return queued.shift();
  if (rlClosed) return "";
  return new Promise((r) => waiting.push(r));
}

// ---------------- run ----------------
async function run() {
  const maxFix = Number(opts["max-fix"] ?? 2);
  const until = opts.until ? String(opts.until).toUpperCase() : null;
  for (;;) {
    const prog = readProgress();
    const nx = nextStep(prog);
    if (!nx) return say("全部步骤已验收。");
    const s = prog.get(nx.id)?.status;
    if (s === STATUS.manual) return say(`\n${nx.id} 待人工，自动推进到此为止：node scripts/handoff.mjs milestone ${nx.milestone}`);
    if (nx.phase === "ui" && executorOf(nx) !== "agy") return say(`\n进入视觉阶段：node scripts/handoff.mjs start ${nx.id}，然后在 Antigravity 中 /jf-ui-step ${nx.id}`);
    if (nx.phase === "ui" && !hasCmd("agy")) return say(`\n进入视觉阶段，但没有 agy：在 Antigravity 应用中交互执行 /jf-ui-step ${nx.id}`);
    if (loadState().current?.id !== nx.id) start(nx.id);
    const st = loadState();
    if (!lastTaskCommit(st.current.base)) execStep(nx.id);
    let r = finish(nx.id);
    let rounds = 0;
    while (r === "fix" && rounds < maxFix) {
      opts.exec = true;
      fix(nx.id);
      r = finish(nx.id);
      rounds++;
    }
    if (r === "fix") return say(`\n${nx.id} 自动修复 ${maxFix} 轮后仍未通过，需要人看一下：.handoff/${nx.id}/`);
    if (r !== "accepted") return;
    if (until && nx.id === until) return say(`\n已推进到 ${until}。`);
  }
}

// ---------------- 分发 ----------------
const table = {
  doctor: () => doctor(),
  status: () => status(),
  start: () => start(pos[0]),
  exec: () => execStep(pos[0]),
  finish: () => finish(pos[0]),
  fix: () => fix(pos[0]),
  accept: () => accept(pos[0]),
  legacy: () => legacy(pos[0]),
  milestone: () => milestone(pos[0]),
  serve: () => serve(),
  run: () => run(),
};
if (!table[cmd]) die(`未知命令 ${cmd}。可用：${Object.keys(table).join(" / ")}`);
await table[cmd]();
