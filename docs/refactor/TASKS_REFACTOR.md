# Jellyfish Studio 公开版重构任务清单（TASKS_REFACTOR.md · 定稿 v3）

> **执行规范**
> 1. 严格按编号执行，**每个 Task 单开一个新会话**。流程由 `node scripts/handoff.mjs` 驱动（见 `HANDOFF.md` §4）：`start TN` 之后，交互执行用 Codex 技能 `$jf-task TN`，无人值守用 `handoff exec TN`。
> 2. 每个 Task 只改「涉及」列出的文件（机器可读版本在 `scope.json`，编辑越界会被钩子拦下，`verify.mjs` S1 再查一遍）。**允许伴随修改的例外**（不算越界）：本文件的「遗留问题」；新增或更新本 Task 对应的 `tests/*.test.mjs`；DOM 变化时同步更新 `scripts/smoke.mjs`（只能新增断言，不得删减或放宽）。计划外问题记到文末「遗留问题」，不要顺手修。
> 3. 执行代理不做 git 写操作，改动留在工作区，由 handoff 代为提交（`TN:` / `TN-fix:`）。**进度表由 handoff 维护**（进行中 → 待审查 → 已验收 / 待人工），执行代理不要改。
> 4. **放行规则**（由 `handoff finish` 自动判定）
>    - **自动化验收** = `node scripts/verify.mjs` 全部通过（红线自检 + `node --check` + `node --test` + 范围 / 测试不减 / 编码 + smoke 与探针），由 handoff 在沙箱外运行，不采信执行方自述。
>    - **中间 Task**（T2–T4、T6、T8–T10）：自动化验收全绿，且自动审查（`jf-review`，只读会话）无严重问题 → 「已验收」，直接进入下一个 Task。一般问题自动记入「遗留问题」。
>    - **里程碑 Task**（T1、T5 + T7、T11）：除上述两项外，还要通过 `handoff milestone Mx`（先跑自动项，再逐条确认真机 / 听感项，清单见 `HANDOFF.md` §6），之前保持「待人工」。T5 的真机项并入 T7 后的 M2 合测：T5 自动化与审查通过后标「已验收（真机并入 M2）」，即可继续 T6。
>    - 验收失败不得进入下一个 Task（`handoff start` 会拒绝）。
> 5. 重构期间禁止视觉换皮（UI 美化在 T11 之后按 `UI_HANDOFF.md` 单独进行）。允许为功能补最小样式。
> 6. 背景依据见同目录 `SECOND_REVIEW.md`（以下简写 SR，已冻结，只按引用的小节查阅），如 「SR §0#4」。
> 7. 需要真机、听感、真实多指触控或 iOS 的项目，执行代理不得自行判定通过，一律列为「待人工」，归入对应里程碑。能客观测量的部分（削波、咔哒、变调、强制回流、浏览器兼容、响应头）由探针脚本自动化，见 T1-6、T4-8、T7-8、T11-7/8。
> 8. **文件迁移**（T4、T7、T8、T9 把文件移到 `core/` 或 `ui/`）：旧路径一律保留为一行 re-export，调用方的 import 不改；T10 统一删除旧路径并改 import。
>
> **通用冒烟清单（S）**：T2 起由 `scripts/smoke.mjs` 自动执行；T2 之前或排查问题时，可用 `node scripts/handoff.mjs serve` 起本地服务打开核对。
> S1 单排 / 双排键盘均能发声，一指双键、滑奏、杠杆力度正常 · S2 双排内置踏板与悬浮踏板（含锁定）正常 · S3 试听曲库播放 / 停止 · S4 打开本地 `.mid` 自动演奏 · S5 打开本地 PDF，1P/2P 翻页、缩放 · S6 实时大谱表、回放、导出 `.mid` / `.pdf` · S7 440/442、Dry/Salon/Hall · S8 桌面 1280×800、手机竖屏 390×844 与矮横屏 915×412 布局无遮挡 · S9 控制台 0 error、0 个 4xx/5xx 请求
>
> 自动化覆盖不到的部分（发声听感、真实多指触控、iOS 生命周期、真机性能）统一放到里程碑人工验收。

## 进度表（每个 Task 结束时更新）

| Task | 状态 | commit | 执行者 | 备注 |
|---|---|---|---|---|
| T1 资产定版 | 已验收 | 2821944 | Codex | 里程碑 M1；下载与转码由 handoff 在沙箱外执行 |
| T2 剥离后端 | 已验收 | 9e507c1 | Codex | 建立 `scripts/smoke.mjs` |
| T3 CSS 清理 | 已验收 | 21991dd | Codex | |
| T4 声部与踏板 | 已验收 | 229c64f | Codex | 听感项并入 M2 |
| T5 加载与 iOS | 已验收（真机并入 M2） | 2a004dd | Codex | 真机项并入 M2 |
| T6 PianoController | 已验收 | fc2a16f | Codex | |
| T7 几何与触控视图 | 待人工 | d63d933 | Codex | 里程碑 M2（合测 T4–T7）；建议拆两次会话 |
| T8 输入与 Transport | 未开始 | | | |
| T9 和弦与乐谱台 | 未开始 | | | |
| T10 装配与偏好 | 未开始 | | | |
| T11 PWA 与发布 | 未开始 | | | 里程碑 M3 |

状态取值：`未开始` / `进行中（完成 x–y）` / `待审查` / `待人工` / `已验收` / `已验收（真机并入 M2）`。

---

## T1 归档分支与资产定版（不改 `web/js`）· 里程碑 M1
- **目标**：仓库内拥有可直接部署、来源干净、体积与内存可控的采样与示范 MIDI。
- **涉及**：`.gitignore`、`scripts/*.py`、新增 `web/assets/samples/v1/**`、`web/assets/demos/**`
- **分工**：执行代理只写脚本（沙箱不联网）；`handoff finish T1` 在沙箱外依次运行 `build_steinway_samples.py` → `fetch_demo_midis.py` → `build_sample_manifest.py` → `check_samples.py`，并把生成的资产提交为 `T1-assets:`。归档分支由 `handoff milestone M1` 从 `pre-refactor` 建立，推送前会让人确认。
- **脚本约定**：三个构建脚本都**无参数可直接运行、可重复运行**；下载缓存放 `.cache/`（加入 `.gitignore`），已下载的不重复下载；失败时非 0 退出并打印原因。
- **操作**
  1. （由 handoff 完成）从 `pre-refactor` tag 建分支 `archive/personal-practice`，M1 通过后推送。
  2. 改写 `scripts/fetch_steinway_dynamics.py` → `scripts/build_steinway_samples.py`：`pp/mf/ff` 三层**全部**从爱荷华 MIS 官网 AIFF 转码；统一参数为单声道、44.1kHz、去前导静音、尾韵 ≤6s 并淡出、各层响度校准；`mf` 输出 88 键；`pp/ff` 输出小三度锚点，锚点统一为 **MIDI 21+3k（A0、C1、E♭1 … C8，共 30 个）**，与 T5 精简档的 `mf` 锚点同一套网格；输出到 `web/assets/samples/v1/{pp,mf,ff}/`（统一降号命名，如 `Db4.mp3`）。
  3. 新增 `scripts/build_sample_manifest.py`：**扫描磁盘**生成 `web/assets/samples/v1/manifest.json`（`[{layer,name,midi,url,bytes}]`），禁止手写清单（SR §2 E3）。脚本末尾自检：条目数等于磁盘文件数、总体积 < 10MB、单文件 < 25MiB，不满足时非 0 退出。
  4. 归档删除 `scripts/fetch_steinway_samples.py`（第三方转存库来源）。`fetch_demo_midis.py` 保留，并在 `web/assets/demos/ATTRIBUTION.txt` 写明 ASAP 来源、作者与 CC BY-NC-SA 4.0。
  5. `.gitignore` 删除 `web/assets/samples/` 与 `web/assets/demos/` 两行，加入 `.cache/`，让资产可以提交入库。
  6. 新增 `scripts/check_samples.py`（用 ffmpeg 的 `astats` / `silencedetect` / `ebur128` 客观检查，把听感验收的大部分前移到自动化）：每个文件峰值 ≤ −0.3 dBFS（无削波）、前导静音 ≤ 10ms、时长 ≤ 6.2s 且末 50ms 电平比峰值低 ≥ 40dB（已淡出、无截断）、同层相邻锚点响度差 ≤ 3 LU、单声道 44.1kHz。传 `--audition <路径>` 时，把 C1/C4/C7 × pp/mf/ff 九个文件按顺序拼成一个 wav（每个之间 0.3s 静音），供人一次听完。任一项不满足时非 0 退出并逐项打印。
- **不做**：不改任何 `web/js`、`web/css`、`web/index.html`。
- **验收**
  - 自动：`build_sample_manifest.py` 自检通过；`check_samples.py` 通过；`verify.mjs` A1（`pp/ff` 各 30 个、`mf` 88 个、清单与磁盘一致、总量 < 10MB）。
  - 人工（M1）：试听 `check_samples.py` 拼好的 audition.wav（约 1 分钟）；ATTRIBUTION 与归档分支由 handoff 自动检查。

## T2 剥离后端与练琴功能（JS + HTML 原子提交）
- **目标**：零 `/api/*`、零 `/piano` 前缀，其余功能不倒退；建立自动冒烟工具。
- **涉及**：删除 `db.py`、`server.py`、`start_studio.*`、`web/mobile.html`、`web/ipad.html`、`web/css/mobile.css`、`web/js/{mobile-app,quiz-module,memory-module,library-module,roulette-module}.js`、`web/vendor/qrcode.min.js`；修改 `web/index.html`、`web/js/app.js`、`web/js/stage-module.js`、`web/js/piano-keyboard.js`、`web/js/audio-engine.js`、`web/js/midi-bridge.js`、`web/sw.js`；新增 `scripts/smoke.mjs`
- **操作**
  1. `index.html`：删除 `nav.main-nav`、`#hard-refresh-btn`、`#open-mobile-sync-btn`、`#mobile-sync-dialog`、`#view-overview/quiz/memory/library/roulette`、`qrcode.min.js`；`#settings-dialog` 暂时只保留关闭按钮与署名说明（T10 再重做，ID 保持不变）。**保留** `body.view-is-stage`（SR §1.2-4）。
  2. `app.js`：删除 `BASE_PATH/apiUrl/api`、`state` 中后端字段、`SAMPLE_MANIFEST_KEY/loadCachedSampleManifest/buildOfflineSteinwayManifest`、`switchView/renderOverview/setupMobileSyncDialog/hardRefreshApp/checkJustRefreshedToast`、四个模块实例及随之失效的 `DEMO_PERFORMANCES` import（SR §1.2-6）；`bootstrap` 末尾保留一次 `syncDockCssHeight()`（原由 `switchView("stage")` 触发，T10 改由 ResizeObserver 接管，SR §1.2-4）；启动时 `fetch("assets/samples/v1/manifest.json")` 加载采样；音色选择改写 `localStorage`（SR §1.2-3）；`localStorage.removeItem("jellyfish_sample_manifest_v1")`；每个 `setupX()` 包 try/catch（SR §1.2-2）。SW 注册改为相对路径 `sw.js`。
  3. `stage-module.js`：替换 `withBase` 为 `import.meta.url` 相对路径（SR §1.2-1）；删除 `db:/mount:` 分组、`_syncLocalFilesToServer`、`_setScoreMode` 自动打开服务端谱、IMSLP 浮窗与 `/api/imslp/search`（可选保留纯外链按钮）、A0 与 CC64 双踩翻页（SR §1.3）；`getDocument` 改为 `{ url, isEvalSupported: false }`；文件名与查询词改用 `textContent`。
  4. `piano-keyboard.js`：删除 `page-turn` 与 `flashFeedback`。`audio-engine.js`：删除 `playFeedback`。`midi-bridge.js`：文案中性化。
  5. **`sw.js` 改为过渡期最小透传模式**（T2–T10 有效，T11 重写）：`install` 中只 `skipWaiting()`，不预缓存；`activate` 中删除全部旧缓存（含 `jellyfish-shell-*` 与旧采样缓存）后 `clients.claim()`；不注册 `fetch` 处理（全部走网络）。这样 T4–T10 新增、移动、删除文件时，不会因 `cache.addAll()` 404 破坏 S9，也不会命中旧缓存。
  6. 新增 `scripts/smoke.mjs`（不进 `web/`，唯一依赖是 Playwright，安装见 `HANDOFF.md` §3）：
     - 用 Node 内置 `http` 在随机端口起 `web/` 静态服，启动无头 Chromium；
     - 用 `page.addInitScript` 给 `AudioScheduledSourceNode.prototype.start` 计数，以计数增加判定「发声」（不在 `web/` 中加任何调试钩子）；
     - 逐项检查 S1–S9：单排 / 双排各 88 键，合成 pointer 事件按下后计数增加、`data-active` 置 1、抬起后归 0（S1）；踏板按下与锁定（S2）；试听曲库播放 / 停止（S3）；取 `web/assets/demos/` 中一首作为本地 `.mid` 上传（S4）；运行时用 `page.pdf()` 生成 2 页 PDF 上传，检查翻页与 1P/2P（S5）；导出 `.mid` / `.pdf` 触发下载（S6）；440/442 与 Dry/Salon/Hall 切换无报错（S7）；在 1280×800、390×844、915×412 三个视口检查键盘与演奏台都在视口内、高度 >0，键中心点命中琴键本身而不是遮挡层（S8，测试脚本内允许用 `elementFromPoint`）；全程 0 console error、0 个 4xx/5xx、0 个 `/api/` 请求（S9）；
     - 传 `--screens <目录>` 时输出 1280×800 与 915×412 两张截图（handoff 会传 `.handoff/TN/screens/before|after`）；
     - **命令行约定**（handoff 与 verify 依赖这些参数）：`--browser chromium|firefox|webkit`（默认 chromium）；`--device iphone`（Playwright 的 iPhone 设备描述，`hasTouch`，用 WebKit）；`--url <地址>`（不起本地服务，直接测远程部署，M3 用）；
     - **检查项登记约定**：每一项都用 `check("S1.single", async () => { … })` 这种「字符串字面量 ID + 函数」登记，ID 一旦出现不得删除或改名（`verify.mjs` S2 按 ID 比对基线，只增不减）；
     - 任一项失败时非 0 退出，并打印逐项结果表。
- **不做**：不删 `staff-svg.js` 的 `KEY_SIGNATURES`（渲染内部依赖，SR §1.4）；不改 CSS（T3）；不实现正式缓存策略（T11）。
- **验收**（自动）：`node scripts/smoke.mjs` 全绿；`AGENTS.md` §7 自检通过；全局搜索 `api/`、`BASE_PATH`、`withBase`、`qrcode`、`flashFeedback`、`playFeedback` 结果为 0。

## T3 死样式清理与布局变量化（CSS）
- **涉及**：`web/css/studio.css`；`web/js/app.js`（仅新增 `--topbar-h` 写入）
- **操作**
  1. 只删除 SR §1.4 列出的死选择器；手机 `@media` 块里**逐条删除**规则，严禁删除整个块；共用类白名单（`.btn* .studio-dialog .dialog-* .field-input* .form-* .toggle-inline .link-btn .muted-note .section-sub .tabular`）与 `score-stand-*` 系列一律保留。
  2. 删除 `.piano-key.is-correct/.is-wrong/.is-target`。
  3. 把 `82px/72px/40px` 等硬编码顶栏高度改为 `var(--topbar-h)`（SR §1.2-7）：`:root` 给默认值 `48px`；`app.js` 新增一个观察 `.topbar` 的 `ResizeObserver` 写入实际高度（T10 再与 dock 观察合并为单一 ResizeObserver）。
- **验收**（自动）：smoke 全绿；改动前后截图由 handoff 自动生成（`start` 时 `.handoff/T3/screens/before`，`finish` 时 `after`），随审查包一起交审查，重点看演奏台高度、无空白带、无遮挡。

## T4 音频引擎 · 声部与踏板（`core/audio-engine.js`）
- **涉及**：`web/js/audio-engine.js` → `web/js/core/audio-engine.js`（旧路径改为 re-export，T10 删除）；新增 `tests/audio-engine.test.mjs`、`scripts/audio-probe.mjs`
- **操作**
  1. API：`noteOn(midi, vel, when?)`、`noteOff(midi, when?)`、`setPedalDepth(0..1, when?)`、`allNotesOff({ fadeSec = 0.06 })`；保留 `setSustain(bool)` 作为 `setPedalDepth(bool ? 1 : 0)` 的兼容包装。
  2. 连续半踏板：声部链为 `src → tone → voiceGain → damperGain → pan`。`d < 0.15` 全制音（≈0.25s）；`0.15–0.75` 时制音时间常数按 `((d-0.15)/0.6)^1.5` 在 0.25s–8s 之间插值，同时降低低通截止频率；`> 0.75` 自由延音。踏板重新踩下时从当前电平保持（Re-pedal 抓音）。
  3. 全局复音上限：移动端 48、桌面 96。淘汰顺序：同音旧声部 → 已释放且最老 → 估算能量最低。淘汰淡出 20–30ms。
  4. 采样查找：每层最近邻距离 ≤3 个半音，否则该层不参与混合；三层都没有时退回合成（SR §2 D5）。
  5. `cancelAndHoldAtTime` 做特性检测，Firefox 降级（SR §1.1）。`masterGain` 之后加末级限幅：`DynamicsCompressor` threshold -3dB、ratio 20、attack 1ms。
  6. 导出唯一常量 `VELOCITY_TIERS = { ppMax: 0.45, ffMin: 0.80 }` 与 `PEDAL_ZONES = { damp: 0.15, free: 0.75 }`，UI 只能引用这两个常量（SR §1.1）。
  7. 单测：把采样查找、制音时间常数、淘汰排序写成不依赖 `AudioContext` 的纯函数并导出，`tests/audio-engine.test.mjs` 覆盖：最近邻 ≤3 半音与超距不参与混合、三层缺失退回合成、`d = 0 / 0.15 / 0.45 / 0.75 / 1` 的时间常数、淘汰顺序。
  8. **音频离线探针**（把听感验收的客观部分自动化）：`AudioEngine` 构造参数允许注入 `{ context }`（默认仍自建 `AudioContext`）。新增 `scripts/audio-probe.mjs`：用 Playwright 在 Chromium 中以 `OfflineAudioContext` 加载引擎与 v1 采样，渲染三个场景并分析 PCM：
     - 踩踏板快弹 30 音（每 60ms 一音，力度交替 0.3/0.95）后全部抬起：全程峰值 ≤ 1.0（末级限幅有效）；每次 noteOff / 淘汰前后 5ms 内相邻样本差的最大值不超过该处 RMS 的 8 倍（无咔哒）；
     - 半踏板：同一音在 d = 0 / 0.45 / 1.0 下按 0.5s 后松开，测松开后衰减 40dB 的时间，须严格递增，且相邻两档比值 ≥ 1.5；
     - 采样只加载一半时按 A0 与 C8：所有 `AudioBufferSourceNode.playbackRate` ∈ [2^(−3/12), 2^(3/12)]（无远距离变调）。
     任一项不满足时非 0 退出并打印数值。`verify.mjs` 从 T4 起自动运行它（P2）。
- **验收**
  - 自动：`node --test tests/`、smoke（Chromium 与 Firefox）与 `audio-probe.mjs` 全绿。Firefox 不报错由 `smoke --browser firefox` 覆盖（M2 时 handoff 自动跑三种浏览器）。
  - 人工（并入 M2）：踩踏板快弹与半踏板三档的**听感确认**（客观指标已由探针检查）。

## T5 音频引擎 · 加载、内存与 iOS 生命周期 · 里程碑（并入 M2）
- **涉及**：`web/js/core/audio-engine.js`、`web/js/app.js`（只改解锁与启动层相关代码）、`web/index.html`（仅启动层结构）；新增 `tests/audio-loading.test.mjs`
- **操作**
  1. 分波次解码，并发 ≤4：第 1 波中央 3 个八度的 `mf` 锚点 → 第 2 波其余 `mf` → 第 3 波 `pp/ff`。移动端（`navigator.maxTouchPoints > 0 && min(screen) < 900`，或 `deviceMemory ≤ 4`）使用精简档：`mf` 只解 30 个锚点，**按小三度（每 3 半音）均匀覆盖 88 键，即 MIDI 21+3k（21、24 … 108）**，与 T1 的 `pp/ff` 锚点同一网格。任一键到最近锚点 ≤1 半音，满足 T4「最近邻 ≤3 半音」规则，高低音区都不会退回合成。
  2. 去掉 `arr.slice(0)`；`_pendingRawBuffers` 最多保留 8 条。
  3. 解锁自愈：`state !== "running"` 时 `resume()`；挂在 `pointerup / touchend / click / keydown`（capture 阶段）上，常驻不移除，作为兜底；监听 `onstatechange` 与 `visibilitychange`；支持时设置 `navigator.audioSession.type = "playback"`。**首音不吞音**：发声路径 `noteOn` 开头若 `state !== "running"`，先同步调用一次 `ensureRunning()`，因此首次 `pointerdown` 发声前也会尝试恢复。**分工**：core 只提供同步方法 `audio.ensureRunning()` 并自己监听 `ctx.onstatechange`；所有 `document/window` 事件监听写在 `app.js`（core 不访问 DOM，红线 2）。T5 时 `app.js` 暂直接调用 `audio.ensureRunning()`，T10 装配时改走 controller。
  4. 启动层「轻触进入演奏台」：在一次 click 内同步完成 resume 并播放 1 帧静音 buffer；同时提示 iOS 静音开关。本 Task 只做结构与最小样式，视觉在 UI 阶段 U6 处理。
  5. 对外派发 `audio:status { state, loaded:{pp,mf,ff}, total, readyRatio, tier }`。
  6. 单测：`tests/audio-loading.test.mjs` 覆盖精简档锚点集合（30 个、MIDI 21+3k）、任一 MIDI 21–108 到最近锚点 ≤1 半音、波次划分与并发上限。
- **验收**
  - 自动：`node --test tests/` 与 smoke 全绿（smoke 需先点击启动层再测 S1）。
  - 人工（并入 M2）：iPhone/iPad Safari 首触即响；锁屏、来电、切后台后回来首下按键即响；Safari 内存（Web Inspector → Timelines）精简档 < 120MB。

## T6 事件总线与 PianoController（引用计数 + 踏板仲裁 + 先发声后绘制）
- **涉及**：新增 `web/js/core/event-bus.js`、`web/js/core/piano-controller.js`、`tests/piano-controller.test.mjs`；修改 `midi-bridge.js`（退化为适配层）、`piano-keyboard.js`、`stage-module.js`、`app.js` 的调用点
- **操作**
  1. `PianoController.press(midi, vel, source)` / `release(midi, source)` / `setPedal(depth, source)` / `panic()`。`source` 形如 `touch:<pid>`、`kbd:<code>`、`midi:<port>`、`demo`、`replay`、`ui-pedal`、`ui-lock`。UI 需要的其他音频能力（解锁、音量、调律、混响、采样加载）由 controller 提供同名透传方法，UI 不直接调用 `audio.*`（T10 装配时完成全部替换）。
  2. 音符：`Map<midi, Map<source, vel>>`；第一个来源进入时发声，最后一个来源离开时才 `noteOff`。同一来源重复按下 = 重击。
  3. 踏板：`depth = max(各来源)`，任一来源只能撤销自己的值（修复 SR §0#4、§2 A4）。
  4. 先发声后绘制：controller 同步调用 audio，视觉事件 `key:visual / pedal:change` 进入队列，由单一帧回调批量派发（修复 SR §2 C1）。帧调度函数由 `app.js` 注入（默认 `requestAnimationFrame`），core 不直接引用它，单测可注入假调度。`app.js` 中 dock 的音名、力度、踏板读数（原 `app.js:536-543` 同步写 DOM）改为订阅这些事件（SR §2 C2）。
  5. `panic()`：释放全部 `touch:*`、`kbd:*` 来源；`ui-lock` 保持不动；暂停 transport。由 `app.js` 监听 `visibilitychange(hidden) / pagehide / blur` 后调用（controller 在 core，不直接监听 DOM 事件）。
  6. 单测：`tests/piano-controller.test.mjs` 用记录调用的假 audio 覆盖：多来源同键任一先松声音保持、同来源重击、踏板 max 仲裁、`ui-lock` 在 `panic()` 后保持、视觉事件同帧合批。
- **验收**（自动）：`node --test tests/` 与 smoke 全绿；smoke 新增两项：示范曲与手指同按一个键，任一方先松开，`data-active` 保持；锁定踏板后停止示范、Space keyup、派发 `blur`，踏板仍保持。

## T7 纯数学键盘几何与触控视图 · 里程碑 M2
- **涉及**：新增 `web/js/core/keyboard-geometry.js`、`tests/keyboard-geometry.test.mjs`、`scripts/perf.mjs`；`piano-keyboard.js` → `web/js/ui/keyboard-view.js`（旧路径 re-export）；`stage-module.js`（仅 A3 悬浮踏板）；`app.js`（仅 `releaseAllPointers` / `panic` 接线）；`studio.css` 中键盘段只做必要的结构调整与 `__cap` 最小适配
- **操作**
  1. `keyboard-geometry.js`（不访问 DOM）：`updateViewport({mode, trackRects:[{left,top,width,height,range}], scrollLeft})`；`hitTest(x, y, prevSet, now)` → `[{midi, vel, normY}]`；导出常量 `BLACK_W=0.60`、`BLACK_H=0.63`、`BLACK_KEY_OFFSETS`、迟滞参数 `enter=max(15%W,4px) / exit=max(23%W,7px)`（黑-白缝 `14%/22%`，像素下限 3px/6px）、45ms 邻键冷却；力度按白键全高统一归一，同一触点的两个音力度相同（SR §2 B1–B3）。另导出力度曲线的反函数，供第 6 步计算力度区位置。
  2. `keyboard-view.js`：指针监听只绑在 shell 上，并 `setPointerCapture`；热路径中禁止 `elementFromPoint / getBoundingClientRect / offset*`；几何快照只在 `ResizeObserver`、scroller 的 `scroll`、模式切换、缩放时刷新。
  3. 修 A1（pointerId 复用）、A3（两处踏板都改 `Set<pointerId>` 并接入 `panic`）；模式切换前 `releaseAllPointers()`。
  4. 双排踏板：纵向拖拽输出连续深度，写 `--pedal-depth`；单击仍是瞬时全踩。
  5. 键 DOM 契约：键根节点静止，由视图写 `left/width/height`；每个键内只建一个 `.piano-key__cap`（`pointer-events:none`），并在 `studio.css` 做最小适配，保证键盘外观与改前一致。`__glow/__touch/__lip/__label/__hint` 留给 UI 阶段 U2。热路径中 JS 只写 `data-active`、`data-vel-tier`、`data-src`（`user|demo|mix`）、`--hit-vel`、`--hit-y`（0..1）；键 `tabindex="-1"`；删除 JS 中全部硬编码颜色。
  6. 布局 CSS 变量：每次刷新几何快照时，在每个 `.piano-track` 上写入 `--white-key-w`、`--key-h`、`--black-h`（px）与 `--zone-mf-y`、`--zone-ff-y`（0..1，用第 1 步的反函数算出 `VELOCITY_TIERS.ppMax / ffMin` 对应的纵向位置）。这 5 个变量只在快照刷新时写，热路径不写；UI 只读（`UI_HANDOFF.md` R1、§4.4、§五）。
  7. 单测：`tests/keyboard-geometry.test.mjs` 覆盖白-白缝与黑-白缝的进入 / 退出迟滞、像素下限、45ms 冷却、一指双键力度相同、`BLACK_H` 边界、`dual88` 两排映射、力度区反函数与 `VELOCITY_TIERS` 一致。
  8. **性能探针** `scripts/perf.mjs`（取代 M2 中「Performance 录制 10 指滑奏」的人工项）：Playwright Chromium，CDP `Tracing` 录制 10 个触点同时滑奏 3 秒（合成 pointer 事件，`dual88` 与 `zoom` 各一次）；断言 pointer 事件处理期间没有 `Layout` / `UpdateLayoutTree` 强制同步布局（Forced reflow），每个 pointerdown 的脚本 + 样式时间 ≤ 1ms（取 p95）。另外模拟 `blur` 与 `visibilitychange(hidden)`，断言全部 `data-active` 归 0。失败时非 0 退出并打印最慢的 5 个事件。
- **验收**
  - 自动：`node --test tests/`、smoke 与 `perf.mjs` 全绿；`verify.mjs` G4（`elementFromPoint`）为空；smoke 新增：按住键时切换 `zoom↔dual88` 后全部 `data-active` 归 0；5 个布局变量在两种模式下都有值。
  - 人工（**M2**，合测 T4–T7）：清单见 `HANDOFF.md` §6。

## T8 输入适配与统一 Transport（示范 / 本地 MIDI / 回放）
- **涉及**：`midi-bridge.js` → 拆为 `core/midi-input.js` + `core/transport.js`（旧路径 re-export）；`demo-repertoire.js` → `core/demo-repertoire.js`（旧路径 re-export）；`stage-module.js` 的回放段；`app.js`（仅注册 `visibilitychange` 与工具栏 `blur()`）；新增 `tests/transport.test.mjs`、`tests/midi-parse.test.mjs`
- **操作**
  1. `midi-input.js`：Web MIDI（不支持时静默降级）+ 电脑键盘；CC64 连续 `data2/127`；设备断开时释放该设备来源（A5）；⌘ keyup 释放全部 `kbd:*`（A6）；Space 的 keydown 与 keyup 都 `preventDefault`，工具栏控件点击后 `blur()`，避免 Space 踏板误触发聚焦按钮（A7）。
  2. `transport.js`：双时钟前瞻（每 25ms 检查 `ctx.currentTime + 0.12s` 窗口），音频用 `when` 排程，视觉进时间戳队列由帧回调消费；`load / play / pause / resume / seek / setTempo(0.5–1.5) / stop`；页面 `hidden` 时自动暂停（C4，监听由 `app.js` 注册）。示范曲、本地 MIDI、「回放刚才的演奏」三者共用（F4），互斥播放。时钟与定时器可注入，便于单测。
  3. 解析器把 CC64 解析为连续值（目前在 `demo-repertoire.js:176-177` 被二值化）。
  4. 派发 `transport:state` 与帧节流的 `transport:progress`。
  5. 单测：`tests/midi-parse.test.mjs` 覆盖 CC64 连续值、noteon 力度 0 视为 noteoff；`tests/transport.test.mjs` 用假时钟覆盖前瞻窗口排程、暂停 / seek / 变速后所有已发声音符都有对应 noteOff、三种来源互斥、`setTempo` 边界。
- **验收**
  - 自动：`node --test tests/` 与 smoke 全绿；smoke 新增：播放中暂停、拖进度、变速后 `data-active` 全部归 0；回放与示范互斥。
  - 人工（并入 M3）：播放 Ondine / La Campanella 时滚动、缩放、开关弹窗，节拍不漂、无残音。

## T9 和弦识别与乐谱台渲染隔离
- **涉及**：新增 `core/chord-detector.js`、`tests/chord-detector.test.mjs`；`stage-module.js` → `ui/stage-view.js`；`staff-svg.js`、`export-utils.js` → `ui/`（三个旧路径均 re-export）
- **操作**
  1. `chord-detector.js`：12 位音级掩码查表 + 低音转位；30ms 起音聚合；识别窗 = 按住的音 + 最近 1.2s 内起音的延音（F5）；拼写统一（默认 ♭ 系，可配置）。输出 `chord:change`。
  2. `stage-view.js`：noteon / noteoff 只更新内存并置 dirty 标记；大谱表在帧回调中重绘（≤30fps）；删除 `void offsetWidth`；水母脉冲限频 ≤4Hz，去掉 `feGaussianBlur` 实时滤镜（C2）。
  3. 订阅 `layout:dock-resized` 重排 PDF，删除外部对 `_schedulePdfRender` 的调用；Blob URL 及时回收（F6）。
  4. 单测：`tests/chord-detector.test.mjs` 覆盖三和弦、七和弦、转位、30ms 聚合、1.2s 识别窗、♭ 系拼写。
- **验收**
  - 自动：`node --test tests/` 与 smoke 全绿（含 S6 导出 `.mid` 与白底 A4 `.pdf`）。
  - 人工（并入 M3）：高速分解和弦与八度无闪烁、60fps。

## T10 入口装配、偏好持久化与「设置 / 关于」面板
- **涉及**：`app.js` → `ui/app.js`；`index.html`；`web/js/ui/*`（偏好读写与剩余 `audio.*` 调用改走 controller）；删除 `web/js/*.js` 旧路径 re-export 文件；`studio.css`（仅设置弹窗的最小样式）
- **操作**
  1. 单向装配：`AudioEngine → EventBus → PianoController → MidiInput / Transport / ChordDetector → KeyboardView / StageView`；单一 `ResizeObserver` 写 `--dock-total-h`、`--topbar-h` 并派发 `layout:dock-resized`。
  2. 偏好统一存为 `jf_prefs_v1`（见 SR §1.5），读取失败用默认值；首次读取时从旧键 `jellyfish_keyboard_zoom_v1 / jellyfish_keyboard_mode_v1` 迁移一次，然后删除旧键。
  3. 「设置 / 关于」弹窗沿用 `#settings-dialog`（与 `UI_HANDOFF.md` R5 一致）：手感开关、MIDI 设备状态、力度区提示开关、署名（Iowa MIS、ASAP CC BY-NC-SA 4.0、PDF.js Apache-2.0、代码 MIT）。
  4. `ui/*` 中剩余的 `audio.*` 调用（含 T5 的 `ensureRunning`）全部改走 controller 透传方法。
- **验收**（自动）：`node --test tests/` 与 smoke 全绿（autoplay 提示可接受）；smoke 新增：改偏好后刷新页面完整恢复、旧键已删除；`AGENTS.md` §7 的 `ui` 私有调用自检为空；`ui/app.js` 只做装配。

## T11 PWA、合规与 Cloudflare Pages 发布 · 里程碑 M3
- **涉及**：`web/sw.js`、`web/_headers`、`web/manifest.webmanifest`、`web/index.html`（仅 `<title>` 与 meta）、`README.md`、新增 `THIRD_PARTY_LICENSES.md`、`scripts/check-deploy.mjs`、`scripts/ui-budget.mjs`
- **操作**
  1. `sw.js`：结束 T2 的过渡透传模式，正式启用：外壳缓存 `jf-shell-<buildId>`，HTML/JS/CSS 走 network-first（离线时回退缓存）；采样缓存 `jf-samples-v1` 走 cache-first；`activate` 后后台读取 `manifest.json` 补齐全部采样缓存（F1）；清理旧前缀；`REL_ASSETS` 与 `web/` 实际文件一致。
  2. `_headers`：`/assets/samples/v1/*`、`/assets/demos/*` 设为 `public, max-age=31536000, immutable`；`/sw.js` 设为 `no-cache`。
  3. manifest 与 `<title>` 改为公开版定位；补 `mobile-web-app-capable`。
  4. `THIRD_PARTY_LICENSES.md` + README（Cloudflare：构建命令留空，输出目录 `web`，**不在构建中运行 scripts**；仓库根的 `package.json` 只含开发依赖 Playwright，在 Pages 项目中设环境变量 `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`，避免安装依赖时下载浏览器）。
  5. smoke 新增离线项：首访等待 SW 就绪与采样缓存补齐后 `context.setOffline(true)` 并刷新，按键计数仍增加。
  6. 部署 Preview：桌面 Chrome/Firefox/Safari、iPad Safari（含添加到主屏后断网冷启动）、iPhone 与 Android 横屏全链路回归（由 `handoff milestone M3` 驱动）。
  7. 新增 `scripts/check-deploy.mjs --url <地址>`：用 `fetch` 检查线上响应头（任取 3 个采样与 1 个示范 MIDI 为 `public, max-age=31536000, immutable`；`/sw.js` 为 `no-cache`；`manifest.json` 可取且条目数与本地一致）、首页 200 且无 4xx/5xx 子资源；失败非 0 退出。
  8. 新增 `scripts/ui-budget.mjs`（供 UI 阶段每步自动检查 `UI_HANDOFF.md` §4.11）：Playwright Chromium 打开首页，在两种键盘模式下统计键盘区 DOM 节点数（≤ 700）、computed `backdrop-filter` 不为 none 的元素数（≤ 2，且与键盘、乐谱画布、大谱表矩形不相交）、键内元素 `will-change` 不为 auto 的数量（= 0）、`.piano-track` 及其祖先的 `transform/zoom/filter/perspective`（= none，R2）；失败非 0 退出。
- **验收**
  - 自动：`node --test tests/`、smoke（含离线项，三种浏览器）、`ui-budget.mjs` 全绿；M3 时 handoff 对 Preview 地址运行 `check-deploy.mjs` 与 `smoke --url`。
  - 人工（**M3**）：清单见 `HANDOFF.md` §6。通过后进入「UI 美化就绪态」。

---

## 遗留问题（执行中追加）
- [T1] Iowa MIS 官网标记 `mf/Gb7` 母带缺失。构建脚本将缺档目标从同层可用的邻键母带移调，并在构建日志列出来源。实际缺档清单和听感待 M1 核对。
- [T1 审查·一般] scripts/handoff.mjs：修复轮生成审查包时只传递上一轮阻塞项，最终放行只将最新一轮的一般和建议问题写入遗留记录。早轮的一般和建议问题虽然仍在审查存档里，却会漏记到遗留问题。（在同一步骤的后续审查结果中保留并去重此前的一般和建议问题，供最终放行时写入遗留记录。）
- [T1 审查·按威胁模型不修] scripts/check_samples.py 的 write_audition 在最后一次 lstat 核对与 wav.replace 之间，可能覆盖由另一进程换入的文件。
- [T1 审查·一般] scripts/check_samples.py：写入新的试听 WAV 完全依赖 os.link。在常见的 exFAT 移动盘上，即使目录可写且目标文件不存在，FFmpeg 也会在生成临时 WAV 后因发布失败而无法交付试听文件。（为不支持硬链接的文件系统提供保留防覆盖语义的写入方式，并覆盖目标已存在时的回归场景。）
- [T1 审查第1轮·一般] scripts/handoff.mjs：基线到 HEAD 的清单列出 6 个变更文件，其中 scripts/handoff.mjs 超出 T1 的允许范围。提交列表将门禁更新列为独立提交，S1 记录检查了 5 个文件，但审查包没有标明 S1 排除了哪个文件。（在审查包中注明独立门禁提交及 S1 实际覆盖的文件范围。）
- [T2 审查第1轮·一般] scripts/smoke.mjs：S3 点击停止后只检查停止按钮是否隐藏，未覆盖后续音符是否停止调度。（保留按钮状态断言，再用已有起音计数器检查停止后没有新的音源启动。）
- [T4] 旧键盘力度条和乐谱台的力度分档回退仍使用 0.44 / 0.78。T7 替换键盘视图时，将两处接入音频引擎导出的 `VELOCITY_TIERS`。
- [T4 审查第1轮·一般] docs/refactor/TASKS_REFACTOR.md:103：T4 自动验收要求 Chromium 与 Firefox smoke 均通过。审查包只记录了 Chromium 通过，执行方的 Firefox 试跑在启动阶段超时。（由 handoff 对同一提交补跑 `smoke --browser firefox`，并将结果纳入审查包。）
- [T6 审查第1轮·一般] web/js/stage-module.js：录音日志现在随视觉事件延迟到 rAF 更新。清空录音时，已经收到但尚未派发的音符仍会在下一帧写回刚清空的日志。（按输入顺序同步更新录音数据，把录音控件和乐谱的绘制留在帧回调中。）
- [T7 审查第1轮·一般] web/js/ui/keyboard-view.js：改前 piano-keyboard.js 在 .dual-ped-btn 上单独绑定了 touchstart/touchmove 的 preventDefault()（stage-module.js 的悬浮踏板仍保留），迁移到 keyboard-view.js 后仅依赖壳层 blockIosGestures，而其在 gestureLockEnabled 为 false 时直接早退；若 CSS 未对 .dual-ped-btn 强制拦截触控滚动，在移动端（尤其 iOS Safari）关闭手势锁后纵向拖拽双排踏板可能触发页面滚动或回弹并引发 pointercancel。（在 keyboard-view.js 的 blockIosGestures 中，于 gestureLockEnabled 早退前对 this._inlineSustainBtn?.contains(e.target) 的 touchstart/touchmove 执行 e.preventDefault()。）
- [T7 审查第1轮·一般] web/js/ui/keyboard-view.js：key:visual 回调仅按单次事件的 source 从 this.visualSources 中删除记录，未在 active === false 时直接清空该 midi 的来源集合；若控制器在 panic 等批量清零场景下未逐个 source 派发释放事件，visualSources 会残留旧来源，导致后续切换 zoom/dual88 时 _decorateKey 误将键标为 data-active="1" 或后续按键的 data-src 误判为 mix。（在 keyboard-view.js 的 key:visual 回调中，当 !active 时直接执行 this.visualSources.delete(midi)。）
- [T7 审查第1轮·一般] web/js/core/keyboard-geometry.js：步骤操作 1 要求在 keyboard-geometry.js 导出迟滞参数与 45ms 邻键冷却常量，当前两者仅内联定义在 pairLimit 与 hitTest 内，未作为命名常量导出。（将白-白/黑-白缝迟滞阈值、像素下限与 45ms 冷却时间提取并 export 为只读常量。）
- [T7 审查第1轮·建议] web/js/ui/keyboard-view.js：_refreshGeometry() 在每次 scroller 的 scroll 事件中都会执行两次 querySelectorAll 并为全部 88 个键重复写入静态字符串 var(--black-h) / var(--key-h)，可减少不必要的滚动期 DOM 遍历与样式写入。（将 key.style.height 的 var(--key-h) / var(--black-h) 赋值移至 _buildKeyRangeTrack 建键时一次性完成。）
- [T7 审查第1轮·建议] scripts/perf.mjs：scripts/perf.mjs 仅对壳层 pointerdown 与 pointermove 监听打 performance.mark，未覆盖同属红线 6 热路径的 pointerup。（在 scripts/perf.mjs 的监听包装条件中补充 pointerup，并将其纳入强制回流区间检查。）


### T11 发布采样定版记录

用户试听确认以 8086/旧 8091 的 146 个 MP3 原始字节为准。正式入口为 `web/assets/samples/v2-iowa-8086/`，旧 T1 30/88/30 单声道说明只适用于历史阶段。A1 逐文件核对 28/88/30、13,000,000 字节上限、声源元数据和 MP3 SHA-256；`check_samples.py` 按定版检查双声道、起音、尾音、绝对响度与削波，而不把相邻音强行归一。旧 T1 模式只在显式 `--legacy-t1` 时启用。未经审批不得原地替换该版本的任何 MP3。
