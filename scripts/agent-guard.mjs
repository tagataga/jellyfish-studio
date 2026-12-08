#!/usr/bin/env node
// agent-guard.mjs — Codex（.codex/hooks.json）与 Antigravity（.agents/hooks.json）共用的钩子。
//   PreToolUse：拦截越界编辑、受保护文件、危险 git、shell 重定向写文件、私自装依赖。
//   Stop：有改动时跑 verify --quick；失败则让代理继续修（每轮最多拦一次，防死循环）。
// 用法：node scripts/agent-guard.mjs --harness codex|agy   （事件类型从 stdin JSON 判断）
import { existsSync } from "node:fs";
import {
  ROOT, currentStepId, gitTry, lines, loadState, matchAny, node, protectedPatterns, relFromRoot, resolveBase, scopePatterns, stepOf,
} from "./lib/handoff-lib.mjs";

const harness = process.argv.includes("--harness") ? process.argv[process.argv.indexOf("--harness") + 1] : null;
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let ev = {};
try {
  ev = JSON.parse(raw || "{}");
} catch {
  process.exit(0); // 读不懂就放行，不阻塞代理；真正的门禁是 handoff finish
}
const isAgy = harness === "agy" || ev.toolCall !== undefined || ev.hookEventName !== undefined;
const event = ev.hook_event_name ?? ev.hookEventName ?? "";

function deny(reason) {
  const msg = `[jf-guard] ${reason}`;
  if (isAgy) {
    process.stdout.write(JSON.stringify({ decision: "deny", reason: msg }));
    process.exit(0);
  }
  process.stderr.write(msg); // Codex：退出码 2 = 拒绝本次工具调用，stderr 作为原因反馈给模型
  process.exit(2);
}
function keepGoing(reason) {
  const msg = `[jf-guard] ${reason}`;
  process.stdout.write(JSON.stringify(isAgy ? { decision: "continue", reason: msg } : { decision: "block", reason: msg }));
  process.exit(0);
}

const id = currentStepId();
const step = stepOf(id);

// ---------------- PreToolUse ----------------
if (/PreToolUse/i.test(event)) {
  const tool = ev.tool_name ?? ev.toolCall?.name ?? "";
  const input = ev.tool_input ?? ev.toolCall?.args ?? {};
  let command = "";
  const files = [];

  if (/^(Bash|run_command|exec_command)$/i.test(tool)) {
    command = Array.isArray(input.command) ? input.command.join(" ") : String(input.command ?? input.CommandLine ?? input.cmd ?? "");
  } else if (/^(apply_patch|Edit|Write)$/i.test(tool)) {
    const patch = Array.isArray(input.command) ? input.command.join("\n") : String(input.command ?? input.patch ?? input.input ?? "");
    for (const m of patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)) files.push((m[1] ?? m[2]).trim());
    if (input.file_path) files.push(String(input.file_path));
  } else if (/^(write_file|edit_file)$/i.test(tool)) {
    if (input.Path ?? input.path) files.push(String(input.Path ?? input.path));
  }

  // 1) 编辑类：范围与受保护文件
  if (files.length) {
    const scope = [...scopePatterns(id), ...(loadState().current?.allowScope ?? [])];
    const prot = protectedPatterns();
    for (const f of files.map(relFromRoot)) {
      if (f.startsWith("..")) deny(`禁止修改仓库外文件：${f}`);
      if (/^\.handoff\/[^/]+\/commit-msg\.txt$/.test(f)) continue; // 执行方可选写的提交摘要
      if (matchAny(f, prot)) deny(`${f} 是受保护文件（交接规则 / 门禁脚本 / 钩子配置），执行代理不得修改。需要改动请写进「遗留问题」。`);
      if (!matchAny(f, scope)) deny(`${f} 不在 ${id} 的「涉及」范围（docs/refactor/scope.json）。计划外问题写进「遗留问题」，不要顺手修。`);
    }
  }

  // 2) shell 命令
  if (command) {
    const c = command.replace(/\s+/g, " ");
    const rules = [
      [/\bgit\b.*\bpush\b/, "git push 由人执行（handoff milestone 中确认后推送）。"],
      [/\bgit\b.*\b(reset --hard|clean -\w*f|rebase|filter-branch|update-ref|tag -d|branch -D)\b/, "禁止改写或丢弃历史。回退请让人用 git restore。"],
      [/\bgit\b(\s+-\S+(\s+\S+)?)*\s+(commit|add|rm|mv|stash|merge|cherry-pick|revert|am|tag|switch|checkout\s+-b)\b/, "执行方不做 git 写操作（Codex 沙箱里 .git 只读）。改动留在工作区即可，handoff 会在沙箱外按约定格式代为提交；想给提交写摘要，就在 .handoff/<编号>/commit-msg.txt 写一行。"],
      [/--no-verify|--dangerously|--yolo/, "禁止绕过校验。"],
      [/\b(Set-Content|Add-Content|Out-File)\b/i, "禁止用 Set-Content/Out-File 写文件（会破坏 UTF-8），请用编辑 / 补丁工具。"],
      [/(?<![=\-2&>])>{1,2}\s*["']?[\w.\-\\/]+\.(m?js|css|html|md|json|py|txt|toml|webmanifest)\b/, "禁止用 shell 重定向写源文件，请用编辑 / 补丁工具。"],
      [/\bnpm\b\s+(i|install|add)\s+(?!-)\S/, "禁止新增依赖（AGENTS.md §4）。"],
      [/\b(Get-Content|cat|type|less|more|head|tail|rg|grep|Select-String)\b[^|;]*\b(web[\\/](vendor|assets)|node_modules)\b/i, "不要读取 web/vendor、web/assets、node_modules（AGENTS.md §6）。"],
    ];
    for (const [re, why] of rules) if (re.test(c)) deny(`${why}\n命令：${command.slice(0, 200)}`);
    if (step?.phase === "ui" && /\b(core|tests)[\\/]/.test(c) && /\b(sed -i|perl -pi|mv|rm|del|Remove-Item|Move-Item|Rename-Item)\b/i.test(c)) {
      deny("UI 阶段 web/js/core 与 tests/ 只读。");
    }
  }
  process.exit(0);
}

// ---------------- Stop ----------------
if (/^Stop$/i.test(event)) {
  if (ev.stop_hook_active || ev.continuationActive) process.exit(0); // 已拦过一次，放行
  const base = resolveBase(id);
  const changed = lines(gitTry(["diff", "--name-only", base]).out).length + lines(gitTry(["ls-files", "-o", "--exclude-standard"]).out).length;
  const commits = lines(gitTry(["log", "--format=%s", `${base}..HEAD`]).out).filter((s) => !s.startsWith("chore(handoff)"));
  if (!changed && !commits.length) process.exit(0); // 还没动手（如开场复述），不拦
  if (!existsSync(`${ROOT}/scripts/verify.mjs`)) process.exit(0);
  const r = node(["scripts/verify.mjs", "--quick", "--task", id], { capture: true, timeoutMs: 170_000 });
  // 未提交不算问题：执行方在沙箱里无法提交，由 handoff 代为提交
  if (r.code !== 0) {
    const fails = r.out.split("\n").filter((l) => /^(FAIL|---)|^\s{2}|^[^\sA-Z]/.test(l)).slice(0, 60).join("\n");
    keepGoing(`verify --quick 未通过：\n${fails}\n\n只修上面列出的问题，修完重新运行 node scripts/verify.mjs --quick，然后按 AGENTS.md §6 汇报。改动留在工作区，不要 git commit。`);
  }
  process.exit(0);
}

process.exit(0);
