# AGENTS.md — Jellyfish Studio（公开版 Web 钢琴）

> 所有 AI 执行代理的共同规则。任务文档在 `docs/refactor/`；视觉阶段另读 `docs/refactor/UI_RULES.md`。

## 1. 定位与技术栈
- Cloudflare Pages 纯静态站点：零后端，发布目录 `web/`，单文件 < 25 MiB，采样总量 < 10 MB。
- 原生 ES Modules，无框架、无打包；使用 Web Audio、Web MIDI、Pointer Events、SVG/Canvas、PWA。
- 必须保留：88 键虚拟键盘（位置力度、一指双键、连续半踏板、`zoom`/`dual88`）、实时和弦、虚拟乐谱台（实时大谱表、本地 PDF/MIDI、回放、导出）、MIDI 试听、施坦威 `pp/mf/ff` 采样；手机触屏与 iOS Safari 是一等公民。
- 必须剥离：一切服务于「外接电钢练琴辅助」的功能（识谱、手账、谱库同步、点歌、A0/踏板翻页、后端）。

## 2. 目录边界
```text
web/
├── index.html  sw.js  manifest.webmanifest  _headers
├── css/                    # 纯视觉；studio.css（UI 阶段新增 tokens.css）
├── assets/samples/v1/      # {pp,mf,ff}/*.mp3 + manifest.json（脚本生成）
├── assets/demos/           # 示范 MIDI + ATTRIBUTION.txt
├── vendor/pdfjs/
└── js/
    ├── core/   # 不访问 DOM：audio-engine piano-controller event-bus keyboard-geometry
    │           #             transport midi-input chord-detector demo-repertoire
    └── ui/     # 只订阅事件、发命令：app keyboard-view stage-view staff-svg export-utils
scripts/        # 本地资产构建、smoke.mjs 与探针；Cloudflare 构建中禁止运行；web/ 不得引用
│               # verify.mjs handoff.mjs agent-guard.mjs lib/ 是交接门禁，执行代理不得修改
tests/          # node --test 单测（*.test.mjs，零依赖，不进 web/）
docs/refactor/  # HANDOFF TASKS_REFACTOR UI_HANDOFF UI_RULES SECOND_REVIEW（只读背景）
│               # scope.json（每步可改文件）review.schema.json MILESTONES.md（handoff 维护）
.agents/        # skills/（jf-task jf-fix jf-ui-step jf-review，Codex 与 Antigravity 共用）、hooks.json（Antigravity）
.codex/         # config.toml、hooks.json（Codex 项目配置，需信任项目后生效）
.handoff/       # handoff 的工作目录（gitignore）：状态、审查包、截图、修复清单
```

## 3. 架构红线
1. **零后端**：`web/` 中不得出现 `/api/`、`/piano`、`credentials`、鉴权与云同步代码。所有路径一律相对路径，或用 `import.meta.url` 解析。
2. **单向依赖**：`ui → core`。`core/*` 禁止访问 `document`、`window` 样式与 DOM；`ui/*` 禁止直接操作 `AudioNode`，也禁止调用其他模块的私有方法（`_xxx`）。
3. **唯一入口**：发声、踏板及其他音频能力（解锁、音量、调律、混响）都经过 `PianoController`；`ui/*` 不直接调用 `audio.*`。
4. **引用计数**：音符状态为 `Map<midi, Map<source, vel>>`；踏板 `depth = max(各来源)`；每个来源只能撤销自己的值。
5. **先发声后绘制**：pointer 与 MIDI 回调里只做「命中计算 → 调用 audio」。视觉更新进入单一 rAF 队列批量执行；SVG 与和弦 DOM 禁止同步重建。
6. **零回流热路径**：`pointerdown/move/up` 中禁止调用 `elementFromPoint`、`getBoundingClientRect`、`offset*`、`client*`；几何快照只在 `ResizeObserver`、scroll、模式切换、缩放时刷新。
7. **单一几何来源**：`core/keyboard-geometry.js` 是唯一真相。`BLACK_W = 0.60`、`BLACK_H = 0.63`、黑键偏移、迟滞（百分比阈值 + 像素下限）、45ms 冷却都只在这里定义。
8. **单一音频常量**：`VELOCITY_TIERS { ppMax: 0.45, ffMin: 0.80 }` 与 `PEDAL_ZONES { damp: 0.15, free: 0.75 }` 只在 `core/audio-engine.js` 定义，UI 只能引用。
9. **音频时钟**：transport 用 `ctx.currentTime` 前瞻约 120ms 排程；页面 `hidden` 时自动暂停。示范、本地 MIDI、回放共用同一个 transport。
10. **防爆音**：释放与淘汰声部都用增益斜坡（≥15ms）后再 `stop()`；`cancelAndHoldAtTime` 必须做特性检测；复音上限移动端 48、桌面 96；`masterGain` 之后有末级限幅。
11. **iOS 生命周期**：`noteOn` 开头若 `state !== "running"` 先同步 `ensureRunning()`（首次 `pointerdown` 不吞音）；`pointerup/touchend/click/keydown` 常驻兜底钩子（监听写在 `ui/app.js`）；`visibilitychange/pagehide/blur` → `panic()`；解码并发 ≤4，移动端用精简档。
12. **DOM 语义接口**：热路径中 JS 只写 `data-active`、`data-vel-tier`、`data-src`、`--hit-vel`、`--hit-y`、`--pedal-depth`；几何快照刷新时另写 `--white-key-w`、`--key-h`、`--black-h`、`--zone-mf-y`、`--zone-ff-y`。禁止在 JS 中写颜色。

## 4. 禁止事项
- 禁止引入框架、CSS 框架或 >100KB 的新依赖（Playwright 仅作开发依赖，不进 `web/`）；禁止运行时请求外部域名（IMSLP 等纯外链跳转除外）。
- 禁止把已剥离的功能或文件（quiz / memory / library / roulette / mobile / ipad / qrcode / server）带回来。
- 禁止手写采样清单；资产变更必须升级 `samples/vN` 路径与 SW 缓存名。
- 禁止在重构 Task 中夹带视觉换皮；UI 工作必须遵守 `docs/refactor/UI_HANDOFF.md`，且不得修改 `js/core/*`。
- 禁止删除或隐藏署名：Iowa MIS（Steinway B）、ASAP Dataset（CC BY-NC-SA 4.0，站点保持非商业）、PDF.js（Apache-2.0）。
- PDF.js 必须使用 `isEvalSupported: false`；用户提供的字符串（文件名等）禁止写入 `innerHTML`。

## 5. 工作方式
- 重构按 `TASKS_REFACTOR.md` 单 Task 推进，视觉按 `UI_HANDOFF.md` §七 单步推进；一次会话只做一个 Task 或一步。开场用技能：Codex 输入 `$jf-task TN`，Antigravity 输入 `/jf-ui-step UN`，修复用 `jf-fix`。
- 只改该 Task「涉及」列出的文件（机器可读版本在 `docs/refactor/scope.json`，编辑越界会被钩子拦下）。**允许伴随修改、不算越界**：对应文档的「遗留问题」（视觉阶段还有「设计决定记录」）；本 Task 的 `tests/*.test.mjs`；DOM 变化时 `scripts/smoke.mjs`（只能新增断言，不得删减或放宽）。
- **进度表由 `scripts/handoff.mjs` 维护，执行代理不要改**。**执行代理不做任何 git 写操作**（`add`、`commit`、`stash` 等；Codex 沙箱里 `.git` 只读，钩子也会拦截）：改动留在工作区，由 handoff 在沙箱外代为提交（`TN:` / `UN:` / `TN-partK:` / `TN-fix:`）。想给提交写摘要，就在 `.handoff/<编号>/commit-msg.txt` 写一行（可选）。放行规则见 `TASKS_REFACTOR.md` 执行规范第 4 条与 `UI_HANDOFF.md` §七，由 handoff 按自动化结果与审查结果判定。
- **完成定义**：本步骤的每条操作都落实了，并且 `node scripts/verify.mjs --quick` 通过。做到这里就汇报、结束，不再自我审查或「再加固一轮」；审查由 handoff 另找审查方做。
- **不写防御代码**：对契约保证不会出现的状态，不加 try/catch、空值检查、回退路径或兼容层；只有红线与 Task 明确要求的地方才做特性检测或兜底（如红线 10、11）。错误让它按原样抛出或非 0 退出，比静默吞掉更好。
- **威胁模型**：`scripts/` 下的构建、检查、探针脚本由开发者在自己电脑上单人、手动、顺序运行。不处理并发进程与竞态（含 TOCTOU）、符号链接 / 硬链接攻击、恶意输入文件、exFAT / 网络盘等非常见文件系统、权限异常；脚本只需正常输入下结果正确、出错时非 0 退出并打印原因、可重复运行。`web/` 只处理正常用户操作和文档点名的平台差异（iOS Safari、移动端、多指触控）。审查方提出超出这个范围的问题，会被降为建议。

## 6. 执行代理须知
- 开工先读本文件与当前 Task 全文。`SECOND_REVIEW.md` 只按 Task 中引用的「SR §x」查阅对应小节，不要通读。
- 不要读取或检索：`web/vendor/**`、`web/assets/**`（二进制）、`node_modules/`。
- 改文件只用编辑 / 补丁工具；禁止用 shell 重定向、`Set-Content`、`Out-File` 写文件（会破坏 UTF-8 中文）。保持 LF，不做全文件格式化，不重排未改动的代码。
- 不要运行 `/init`，不要改写 `AGENTS.md`、`UI_RULES.md`、`docs/refactor/scope.json` 和第 2 节列出的门禁脚本与钩子配置（钩子会拦截）。
- 不要 `git push`、`commit`、`--amend`、`reset --hard` 等写入或改写历史的操作；提交、推送与资产下载由 handoff 在沙箱外执行。只读的 `git status`、`git diff`、`git log` 可以用。
- 如实汇报：「已自动验证」写明命令与结果；真机、听感、真实触控、iOS 列为「待人工」。没跑过的项禁止写成通过。handoff 会在沙箱外重跑全部检查，并把你的汇报与实际结果一起交给审查方比对。
- 收尾输出：开场复述（5 行内）、改动文件清单（`git diff --name-only` 对基线）、§7 结果、待人工项、新增遗留问题；修改了 smoke 时单独说明改了哪些断言。

## 7. 自动化验收（结束前在仓库根运行）
```bash
node scripts/verify.mjs --quick     # 沙箱内自检：红线 grep、node --check、node --test、范围、测试不减、编码、提交格式
node scripts/verify.mjs             # 完整版：再加 smoke 与探针（需要本地端口与浏览器；沙箱拦截时交给 handoff 跑）
```
`verify.mjs` 按当前步骤自动启用检查，输出逐项结果表，任一项 FAIL 时退出码为 1。检查内容：

| 键 | 内容 | 起始 |
|---|---|---|
| G1 | `web/`（不含 `vendor/`）无 `/api/`、`BASE_PATH`、`withBase`、`credentials`、`qrcode` | T2 |
| G2 | 已剥离功能与文件不回流 | T2 |
| G3 | `core/*` 无 `document.`、`getBoundingClientRect`、`elementFromPoint` | T4 |
| G4–G6 | `web/js` 无 `elementFromPoint`；`ui/*` 无私有调用与直接 `audio.*`；`ui/*` 不在 JS 中写颜色 | T7 |
| G7 | 无 `isEvalSupported: true` | 始终 |
| N1 / N2 | `node --check` 全部 JS；`node --test` 全部 `tests/*.test.mjs` | 始终 / 有 tests 后 |
| S1 / S2 | 只改 `scope.json` 中本步骤的文件；单测用例数、skip 数与 smoke 检查项只增不减 | 始终 |
| E1 / C1 / C2 | UTF-8 无 BOM、LF、无乱码；提交信息格式；已提交 | 始终 |
| H1 | 新增 `innerHTML` 列出来交审查确认（不判失败） | 始终 |
| A1 | 采样 30/88/30、清单与磁盘一致、总量 < 10MB | T1 |
| B1 | 视觉阶段新增 CSS ≤ 40KB、不新增图片 | U1 |
| P1–P4 | smoke、audio-probe、perf、ui-budget（完整模式） | T2 / T4 / T7 / T11 |
