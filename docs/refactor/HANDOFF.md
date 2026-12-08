# Jellyfish Studio 交接说明（HANDOFF.md）

> 本文件给「人」看：谁做什么、流程怎么跑、什么时候需要人上真机。
> 给 AI 看的规则：仓库根 `AGENTS.md`（共同规则）和同目录 `UI_RULES.md`（视觉阶段）。
> 流程由 `node scripts/handoff.mjs` 驱动：开会话、贴提示词、导出 diff、找审查、改进度表、打标签都由脚本完成，人只做里程碑的真机 / 听感确认与推送确认。

---

## 1. 分工

| 阶段 | 执行方 | 依据 | 说明 |
|---|---|---|---|
| 重构 T1–T11 | Codex（GPT 系模型，ChatGPT Plus 额度） | `AGENTS.md` + `TASKS_REFACTOR.md` | 一个 Task 一个会话；`handoff exec` 无人值守，或交互输入 `$jf-task TN` |
| 视觉 U1–U7 | Antigravity（内置 Claude Sonnet，需 Google AI Pro / Ultra；没有时用默认 Gemini） | `AGENTS.md` + `UI_RULES.md` + `UI_HANDOFF.md` §七 | T1–T11 全部「已验收」后才开始；交互输入 `/jf-ui-step UN` |
| 审查 | 自动：只读 `codex exec` 会话（`--sandbox read-only --ephemeral`，结构化输出） | 审查包 `.handoff/<编号>/bundle.md` | 不接触仓库写权限，只审不改；可选 `--reviewer agy` 换成 Gemini 做跨模型审查 |
| 门禁 | `scripts/verify.mjs` + 钩子 `scripts/agent-guard.mjs` | `docs/refactor/scope.json` | 沙箱外重跑全部检查，不采信执行方自述；编辑越界当场拦截 |
| 人工 | 我们自己 | `handoff milestone M1–M4` | 只做真机 / 听感确认、Preview 部署、推送确认 |

**为什么审查默认用 Codex**：Codex 的 `exec` 支持只读沙箱与 `--output-schema`，审查结果是可解析的 JSON，脚本能据此自动放行或生成修复清单。视觉阶段执行方是 Claude / Gemini，审查方 GPT，天然是不同模型；重构阶段执行方与审查方同为 GPT 系，但审查会话是全新的、只看审查包，且门禁只认自动化结果。装了 Antigravity CLI（`agy`）时可用 `--reviewer agy` 做跨模型审查（实验性，失败会自动退回 Codex）。

---

## 2. 交接包落仓后的结构

```text
<仓库根>/
├── AGENTS.md                  # 共同规则（Codex 与 Antigravity 都会自动读取）
├── .gitattributes             # 统一 LF；仓库已有同名文件时 setup 合并，不覆盖
├── .codex/config.toml         # Codex 项目配置：workspace-write 沙箱、不联网（需信任项目）
├── .codex/hooks.json          # Codex 钩子 → scripts/agent-guard.mjs
├── .agents/hooks.json         # Antigravity 钩子 → 同一个 agent-guard.mjs
├── .agents/skills/            # jf-task / jf-fix / jf-ui-step / jf-review（两个工具共用）
├── scripts/
│   ├── handoff.mjs            # 流程编排（本文 §4）
│   ├── verify.mjs             # 自动化验收唯一入口（AGENTS.md §7）
│   ├── agent-guard.mjs        # 钩子：越界编辑、受保护文件、危险命令拦截；Stop 时自检
│   └── lib/handoff-lib.mjs
└── docs/refactor/
    ├── HANDOFF.md  TASKS_REFACTOR.md  UI_HANDOFF.md  UI_RULES.md  SECOND_REVIEW.md
    ├── scope.json             # 每步可改文件（与各 Task「涉及」一致，改一处要同步另一处）
    ├── review.schema.json     # 审查输出格式
    └── MILESTONES.md          # 里程碑验收记录（handoff 追加）
```

`.handoff/`（gitignore）是 handoff 的工作目录：`state.json`、每步的 `verify.json`、`<编号>.diff`、`bundle.md`、`review.json/md`、`fix-request.md`、执行方汇报、`screens/before|after`。

后续由 Task 生成：`scripts/smoke.mjs`（T2）、`tests/*.test.mjs`（T4 起）、`scripts/audio-probe.mjs`（T4）、`scripts/perf.mjs`（T7）、`scripts/check-deploy.mjs` 与 `scripts/ui-budget.mjs`（T11）。

---

## 3. 一次性准备

在交接包根目录运行（详见交接包 `README.md`）：

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1 -RepoRoot "<仓库根>" -InstallTools
```

它完成：工具安装（winget）、git 基线与 `pre-refactor` 标签、放入交接包（合并 `.gitattributes`）、`.gitignore`、`git add --renormalize .`、`package.json`（`type=module`、`private`）、Playwright 与三种浏览器、提交、`handoff doctor`。

之后只剩三件只能由人做的事：`codex login`（ChatGPT 账号，不要设 `OPENAI_API_KEY`）；在仓库根运行一次 `codex`，**信任项目**并在 `/hooks` 中**信任 jf-guard 钩子**（不信任时 `.codex/` 配置与钩子不生效，门禁仍由 verify 兜底）；`node scripts/handoff.mjs doctor --agents` 确认 Codex 读到了规则。

---

## 4. 日常流程

### 4.1 全自动推进（推荐）

```powershell
node scripts/handoff.mjs run
```

每个步骤依次执行：`start`（门禁、进行中、基线标签、改动前截图）→ `exec`（`codex exec` 新会话执行 `jf-task`）→ `finish`（沙箱外完整验收、审查包、只读审查）→ 有问题时 `fix --exec` 自动修复（默认最多 2 轮）→ 放行。遇到以下情况停下：里程碑（待人工）、自动修复 2 轮仍失败、进入视觉阶段、执行方异常退出（额度用尽等，稍后重跑同一命令即可续上）。`--until T6` 可以推进到指定步骤为止。

### 4.2 单步命令

| 命令 | 作用 |
|---|---|
| `handoff status` | 进度表与下一步 |
| `handoff start TN` | 检查前序已验收、工作区干净 → 进度表「进行中」→ 标签 `jf/TN-base` → 改动前截图（T3 起）→ 打印开场方式 |
| `handoff exec TN [--ops 1,7]` | 无人值守执行；大 Task 可分次（T2、T7、T8），提交信息自动用 `TN-partK:` |
| 交互执行 | Codex 中输入 `$jf-task TN`；Antigravity 中输入 `/jf-ui-step UN` |
| `handoff finish TN` | T1 先在沙箱外生成资产 → `verify.mjs` 完整验收 → `.handoff/TN/bundle.md` → 只读审查 → 通过则放行，否则生成 `fix-request.md` |
| `handoff fix TN [--exec]` | 按修复清单修（交互：`$jf-fix TN`） |
| `handoff accept TN [--force "理由"]` | 手动放行（finish 通常会自动完成）；强制放行的理由记入遗留问题 |
| `handoff milestone Mx [--url] [--only-failed]` | 里程碑：自动项 → 逐条确认人工项 → 记录到 `MILESTONES.md` |
| `handoff serve` | 局域网静态服务，打印真机访问地址 |

选项：`--executor codex|agy`、`--reviewer codex|agy`、`--model`、`--effort`、`--browsers chromium,firefox,webkit`、`--skip-review`（改为人工审查 bundle.md）、`--allow-scope <文件>`（审查确认后放宽 S1，记录在 state 中）。

### 4.3 放行规则（handoff 自动判定）

- **中间步骤**（T2–T4、T6、T8–T10、U1–U6）：`verify.mjs` 全绿 + 审查无「严重」→「已验收」；「一般 / 建议」自动记入遗留问题。
- **审查收敛**：「严重」必须写出依据和正常使用中的触发条件，写不出的由 handoff 自动降为一般。`scripts/` 是单人本机脚本，并发、竞态、链接攻击、非常见文件系统不在威胁模型内（AGENTS.md §5）。第二轮起审查方只看「上一轮问题是否解决」和「本轮修复 diff 是否引入倒退」，既有代码里的新发现最多记一般；`finish --fresh-review` 可强制从头审。修复清单只列必须修的问题，修复会话固定 medium 推理强度。审查 3 轮仍未放行时 handoff 停下，由人决定继续 `fix` 还是 `accept --force "理由"`。
- **T5**：同上，标「已验收（真机并入 M2）」。
- **里程碑**（T1、T7、T11、U7）：先标「待人工」，`handoff milestone` 全部通过后才「已验收」。
- 前序未验收时 `handoff start` 拒绝开始。

### 4.4 推理强度与会话拆分

`handoff exec` 按下表自动传 `-c model_reasoning_effort`：

| Task | 推理强度 | 会话安排 |
|---|---|---|
| T1 | medium | 1 次（写脚本）；资产由 finish 生成 |
| T2 | medium | 1–2 次；可拆成「删文件 + index.html + sw.js」与「app.js / stage-module.js + smoke.mjs」 |
| T3 | medium | 1 次 |
| T4–T6 | high | 各 1 次 |
| T7 | high | 2 次：`--ops 1,7,8`（几何、单测、perf）一次，`--ops 2-6`（视图）一次 |
| T8 | high | 1–2 次：midi-input 与 transport 可分开 |
| T9–T11 | medium | 各 1 次 |

**省额度**：每个步骤都是新会话；开场技能只让代理读必要文档；验收失败只修清单中的问题；余量用 Codex 的 `/status` 查看。

---

## 5. 钩子做什么（Codex 与 Antigravity 共用 `agent-guard.mjs`）

| 时机 | 拦截 / 动作 |
|---|---|
| 编辑前（apply_patch / write_file / edit_file） | 不在 `scope.json` 本步骤范围内的文件；受保护文件（AGENTS.md、UI_RULES.md、门禁脚本、钩子配置、scope.json、vendor/pdfjs 等）；仓库外文件 |
| 命令前（Bash / run_command） | `git push`、`reset --hard` 等改写历史；`git add` / `commit` / `stash` 等写操作（提交由 handoff 代做）；`Set-Content` / `Out-File` / 重定向写源文件（防 UTF-16 乱码）；`npm i <包>`；读取 `web/vendor`、`web/assets`、`node_modules` |
| 代理准备结束（Stop） | 有改动时跑 `verify.mjs --quick`；失败就让代理继续修（每轮最多拦一次，防死循环） |

**提交由 handoff 代做**：Codex 的 `workspace-write` 沙箱里 `.git` 是只读的，执行方无法 `git add` / `commit`。执行方只把改动留在工作区；`exec` / `fix --exec` 结束后和 `finish` 开头，handoff 在沙箱外 `git add -A` 并按约定格式提交（首次 `TN: <Task 标题>`，之后 `TN-fix: 第 k 轮修复`，分次执行 `TN-partK: 操作 …`）。执行方可以在 `.handoff/<编号>/commit-msg.txt` 写一行摘要代替默认说明。越界文件同样会被提交，然后由 S1 判失败，进入修复清单。

钩子是第一道防线；最终门禁是 `handoff finish` 在沙箱外运行的 `verify.mjs`。钩子没生效（项目未信任）时，越界会在 finish 时被 S1 拦下。

---

## 6. 里程碑

`handoff milestone Mx` 先跑自动项，再逐条询问人工项（y / n / s，n 时写一句现象）。结果追加到 `MILESTONES.md`；不通过时按项目归属生成对应 Task 的修复清单，修复后 `milestone Mx --only-failed` 只复测失败项。

| 里程碑 | 自动项（handoff 跑） | 人工项（真机 / 听感） |
|---|---|---|
| **M1**（T1 后） | 资产生成与 `check_samples.py`（削波、前导静音、尾韵截断、响度）；A1 数量与清单；ATTRIBUTION；建立 `archive/personal-practice` | 听一遍自动拼好的 audition.wav（C1/C4/C7 × 三层，约 1 分钟）；通过后确认推送归档分支 |
| **M2**（T7 后，合测 T4–T7） | 三种浏览器 smoke（Firefox 不报错）；WebKit + iPhone 触屏模拟；`audio-probe`（快弹削波 / 咔哒、半踏板三档衰减递增、加载期变调）；`perf`（10 指滑奏无强制回流、切后台 0 粘键）；启动局域网服务 | iPhone / iPad：首触即响；锁屏、来电、切后台后首下即响；精简档内存 < 120MB；快弹与半踏板听感；示范曲同键与锁定踏板手感；缝隙轻晃不连击；一指双键力度听感 |
| **M3**（T11 后，合测 T8–T11） | 三种浏览器 smoke（含离线项）；Preview 地址的 `check-deploy`（immutable / no-cache）与远程 smoke | iPad 主屏 PWA 断网冷启动；Ondine / La Campanella 节拍与残音听感；分解和弦无闪烁；iPhone / Android 横屏全链路；macOS 真机 Safari |
| **M4**（U7） | 三种浏览器 smoke；`ui-budget`（DOM ≤700、backdrop-filter、will-change、R2 祖先属性）；B1 CSS 增量与图片 | `UI_HANDOFF.md` §六 每一项（脚本直接读取 §六 的勾选项逐条询问） |

**Preview 部署**（M3）：推送分支让 Cloudflare Pages 自动构建预览，或 `npx wrangler pages deploy web --branch preview`；把地址传给 `handoff milestone M3 --url <地址>`。Service Worker 与「添加到主屏」需要 HTTPS，局域网 `serve` 下不可测。

---

## 7. 常见坑

| 坑 | 表现 | 现在的对策 |
|---|---|---|
| 汇报「已验证」但没跑 | 把听感、触控写成通过 | finish 在沙箱外重跑 verify；审查包把执行方汇报与实际结果并排给审查方比对 |
| 为了通过而放宽测试 | 断言被删、阈值调松、加 skip | S2 机械检查用例数、skip 数、smoke 检查项 ID 只增不减；语义放宽由审查第 2 项把关 |
| 顺手重构或格式化 | 「涉及」以外的文件出现在 diff | 钩子编辑前拦截 + S1；确属必要时审查确认后 `finish --allow-scope <文件>` |
| 沙箱拦截 smoke | 端口监听或 Chromium 启动失败 | 代理只跑 `verify --quick`；smoke 与探针由 handoff 在沙箱外跑 |
| 运行 `/init` 覆盖 AGENTS.md | 定稿被改写 | AGENTS.md 是受保护文件，钩子拦截；S1 兜底 |
| 写坏中文编码 / 换行混乱 | 乱码、整文件 diff | 钩子拦截 Set-Content / 重定向；E1 检查 BOM、CRLF、非法 UTF-8、新增 U+FFFD |
| 多次提交时 diff 起点算错 | 审查漏看或多看 | 基线用标签 `jf/TN-base`，不再手算 `HEAD~1` |
| 修复永不收敛 | 每轮审查挑出一批新的「严重」，执行方越修越防御（竞态、链接、exFAT…） | 威胁模型写进 AGENTS.md；严重须有触发条件；修复轮只审增量；一般问题不进修复清单；3 轮上限交给人 |
| 门禁中途更新 | 已在跑的仓库需要新版脚本 | `handoff\update.ps1 -RepoRoot <仓库>`：只覆盖有变化的门禁文件，单独提交 `chore(handoff)`，S1 不算越界 |
| 额度用尽 | `codex exec` 异常退出 | `run` 停下；稍后重跑同一命令，从进度表与 state 续上 |
| 上下文被压缩后忘记红线 | 会话后半段越界 | 一个步骤一个会话；大 Task 用 `--ops` 拆开；钩子不依赖模型记忆 |
| 钩子没生效 | 越界编辑没被当场拦下 | 项目未信任或钩子未信任：codex 中 `/hooks` 信任；finish 的 S1 仍会拦下 |
