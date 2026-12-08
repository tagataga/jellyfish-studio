---
name: jf-fix
description: 按 handoff 生成的问题清单修复 Jellyfish Studio 的某个 Task 或 UI 步骤（自动化验收失败、审查严重问题、里程碑真机失败）。用户输入「$jf-fix T4」或「修 U2 的问题」时使用。
---

# 按问题清单修复

输入：步骤编号 `TN` 或 `UN`。问题清单在 `.handoff/<编号>/fix-request.md`（由 `node scripts/handoff.mjs` 生成）。

1. 读 `AGENTS.md`、问题清单，以及该步骤的要求：重构阶段是 `docs/refactor/TASKS_REFACTOR.md` 的 `## TN`；视觉阶段是 `docs/refactor/UI_RULES.md` 与 `docs/refactor/UI_HANDOFF.md` §七 的 UN。
2. **只修清单中「必须修」的问题**，不扩大范围，不重构其他代码。「一般问题」只在与必须修的问题直接相关时顺带处理。
3. 能用单测或 smoke 断言复现的问题，先补断言（确认它失败），再修。断言只能新增，不得删减或放宽。
4. 自检 `node scripts/verify.mjs --quick` 到全部通过。
5. 提交：`git commit -m "<编号>-fix: <摘要>"`。不要 push，不要 `--amend`，不要改进度表。
6. 按 `AGENTS.md` §6 汇报，逐条说明每个问题怎么修的、用什么验证的。
