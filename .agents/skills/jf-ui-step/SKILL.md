---
name: jf-ui-step
description: 执行 Jellyfish Studio 视觉阶段的一步（U1–U7）。用户输入「/jf-ui-step U2」「做 U2」时使用。
---

# 执行一个视觉步骤

输入：步骤编号 `UN`。

1. 读 `AGENTS.md` 和 `docs/refactor/UI_RULES.md`，再读 `docs/refactor/UI_HANDOFF.md` 的 §一、§4.1–4.2、§4.11、§五，以及 §七 中 UN 对应的设计小节。只做 UN。
2. 动手前列出要改的文件和选择器。改动前截图已由 handoff 生成在 `.handoff/UN/screens/before/`（1280×800 与 915×412），先看一眼。
3. 修改时可以用内置浏览器预览（浏览器子代理）对照效果：先 `node scripts/handoff.mjs serve` 起本地服务，再打开它打印的地址，分别在 1280×800 与 915×412 视口检查。只用于自查，不需要另存截图，改动后截图由 handoff 自动生成。
4. `web/js/core/*`、`tests/`、`scripts/`（smoke 除外）只读；越界编辑会被钩子拦下。需要 core 配合的改动写进 UI_HANDOFF.md §七「遗留问题」，自行做的设计取舍写进「设计决定记录」。**不要改进度表**。
5. 自检 `node scripts/verify.mjs --quick` 到全部通过。本步骤要求都落实、`--quick` 通过就算完成，直接提交汇报，不再自我审查或额外打磨（`AGENTS.md` §5「完成定义」）。
6. 不要 git add / commit：改动留在工作区，handoff 会代为提交 `UN: <标题>`（想写摘要就在 `.handoff/UN/commit-msg.txt` 写一行）。按 `AGENTS.md` §6 汇报。真机、真实触控、听感一律写「待人工」（归入 U7）。
