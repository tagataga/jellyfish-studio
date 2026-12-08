---
name: jf-task
description: 执行 Jellyfish Studio 重构阶段的一个 Task（T1–T11），或其中指定的几步操作。用户输入「$jf-task T4」「做 T4」「执行 Task 4 的操作 1–3」时使用。
---

# 执行一个重构 Task

输入：用户消息里的 Task 编号 `TN`，可能附「只做操作 X–Y」。

1. 读 `AGENTS.md`，再读 `docs/refactor/TASKS_REFACTOR.md` 的「执行规范」和 `## TN` 全文。`SECOND_REVIEW.md` 只按 Task 中引用的「SR §x」查对应小节。不读其他文档。
2. 动手前用 5 行以内复述：目标、涉及文件、「不做」、自动验收项、归入里程碑的人工项。交互会话里复述后直接开工，不必等确认；非交互运行时把复述放在最终汇报开头。
3. 只改「涉及」文件。编辑越界会被钩子拦下（范围定义在 `docs/refactor/scope.json`），被拦说明那件事不属于本 Task：写进 `TASKS_REFACTOR.md` 文末「遗留问题」，不要绕过。
4. **不要改进度表**。状态由 `node scripts/handoff.mjs` 维护。
5. 写最直接的实现：遵守 `AGENTS.md` §5 的「不写防御代码」与「威胁模型」，不要为不会出现的状态加 try/catch、空值检查、回退或兼容层。
6. 自检：`node scripts/verify.mjs --quick`，FAIL 必须修到通过。smoke 与探针需要本地端口和浏览器，由 handoff 在沙箱外运行；环境允许时也可以直接跑 `node scripts/verify.mjs`。**操作都落实、`--quick` 通过就算完成**，直接汇报，不要再自我审查一轮。
7. **不要 git add / commit**（沙箱里 `.git` 只读，钩子也会拦）。改动留在工作区，handoff 会代为提交 `TN: <标题>`。想写提交摘要，就在 `.handoff/TN/commit-msg.txt` 写一行（可选）。
8. 按 `AGENTS.md` §6 的格式汇报。没有跑过的项不得写成通过；真机、听感、真实多指触控、iOS 一律写「待人工」。
