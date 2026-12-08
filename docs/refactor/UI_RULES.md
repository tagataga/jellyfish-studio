# UI_RULES.md — 视觉阶段执行规则（Antigravity · Claude Sonnet）

> 视觉阶段（U1–U7）的专用规则。每个会话开场先读仓库根 `AGENTS.md`，再读本文件；两者冲突时以 `AGENTS.md` 的红线为准。
> 本文件不依赖工具自动加载，开场提示词（`HANDOFF.md` §5.5）会显式要求读取。

## 1. 阶段门禁
- 开工前查看 `docs/refactor/TASKS_REFACTOR.md` 的进度表：T1–T11 必须全部为「已验收」。否则停止，只汇报现状，不改任何文件。
- 一次会话只做 `docs/refactor/UI_HANDOFF.md` §七 中的一步（U1–U7），按顺序推进。

## 2. 可改范围
- 可改：`web/css/*`、`web/index.html`、`web/js/ui/*` 中纯渲染的代码（DOM 模板、类名、对 CSS 变量的读取）。
- 例外：新增或删除静态文件时，只允许同步修改 `web/sw.js` 的 `REL_ASSETS` 列表与 buildId。
- 伴随修改（不算越界）：`UI_HANDOFF.md` §七 的设计决定记录与遗留问题（进度表由 handoff 维护）；DOM 变化时 `scripts/smoke.mjs`（只能新增断言，不得删减或放宽）。
- 范围的机器可读版本在 `docs/refactor/scope.json`；编辑 `core/`、`tests/` 等只读区会被钩子拦下。
- 只读：`web/js/core/*`、`web/assets/**`、`scripts/` 中除 smoke 以外的文件、`tests/`。需要 core 新增事件或字段时，写进 §七「遗留问题」，不要自己改。

## 3. 设计依据
- UI_HANDOFF 的红线 R1–R7 与 §4.11 性能预算是硬约束。视觉效果与它们冲突时，放弃效果。
- 视觉细节以 UI_HANDOFF §四 为准。§四 没写到的地方沿用「夜间音乐厅 · 乌木与象牙」原则：琴是主角，只用黄铜一种强调色。
- 自行做出的设计取舍写进 §七「设计决定记录」，一条一行。

## 4. 每步验收与收尾
- **截图对比**：改动前截图由 `handoff start UN` 生成在 `.handoff/UN/screens/before/`，改动后截图由 `handoff finish UN` 生成在 `after/`（都是 1280×800 与 915×412）。修改过程中可以用内置浏览器预览（`node scripts/handoff.mjs serve` 起本地服务）自查效果，不需要另存截图。
- **自动化**：结束前跑 `node scripts/verify.mjs --quick` 到全部通过；smoke 与 `ui-budget.mjs` 由 handoff 在 finish 时运行。
- **放行**：由 handoff 判定（UI_HANDOFF §七）。U7 是里程碑 M4，由 `handoff milestone M4` 驱动真机全量回归。
- 真机、真实触控、听感一律列为「待人工」，归入 U7，不得自行判定通过。
- 不做 git 写操作：改动留在工作区，由 handoff 代为提交 `UN: <标题>`。按 `AGENTS.md` §6 的格式汇报。不要改 §七 进度表。
