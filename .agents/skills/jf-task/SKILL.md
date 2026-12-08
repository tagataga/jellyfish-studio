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
5. 自检：`node scripts/verify.mjs --quick`，FAIL 必须修到通过。smoke 与探针需要本地端口和浏览器，由 handoff 在沙箱外运行；环境允许时也可以直接跑 `node scripts/verify.mjs`。
6. 提交：`git commit -m "TN: <标题>"`。只做部分操作时用 `TN-partK: <摘要>`。不要 push，不要 `--amend`。
7. 按 `AGENTS.md` §6 的格式汇报。没有跑过的项不得写成通过；真机、听感、真实多指触控、iOS 一律写「待人工」。
