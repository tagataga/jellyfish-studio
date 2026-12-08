---
name: jf-fix
description: 按 handoff 生成的问题清单修复 Jellyfish Studio 的某个 Task 或 UI 步骤（自动化验收失败、审查严重问题、里程碑真机失败）。用户输入「$jf-fix T4」或「修 U2 的问题」时使用。
---

# 按问题清单修复

输入：步骤编号 `TN` 或 `UN`。问题清单在 `.handoff/<编号>/fix-request.md`（由 `node scripts/handoff.mjs` 生成）。

1. 读 `AGENTS.md`、问题清单，以及该步骤的要求：重构阶段是 `docs/refactor/TASKS_REFACTOR.md` 的 `## TN`；视觉阶段是 `docs/refactor/UI_RULES.md` 与 `docs/refactor/UI_HANDOFF.md` §七 的 UN。
2. **只修清单中「必须修」的问题**，每条用最小改动修到「触发条件」不再出现即可。不扩大范围，不重构，不顺带加固清单以外的代码。清单里没列出的一般 / 建议问题不要处理。
3. 遵守 `AGENTS.md` §5 的「不写防御代码」与「威胁模型」。修复方向如果要求为威胁模型以外的情况（并发、竞态、链接攻击、非常见文件系统等）加防御，不要照做：在汇报里写明「按威胁模型不修」和理由，交给下一轮审查与人判断。
4. 问题能用一条单测或 smoke 断言自动复现时，补这一条断言（确认它先失败），再修。不能自动复现的不要硬造测试。断言只能新增，不得删减或放宽。
5. 自检 `node scripts/verify.mjs --quick` 到全部通过，就算完成，不再自我审查一轮。（C2「工作区已提交」只是提示，不用管。）
6. **不要 git add / commit**，不要改进度表。改动留在工作区，handoff 会代为提交 `<编号>-fix: …`；想写提交摘要，就在 `.handoff/<编号>/commit-msg.txt` 写一行（可选）。
7. 按 `AGENTS.md` §6 汇报，逐条说明每个问题怎么修的、用什么验证的；没修的写明理由。
