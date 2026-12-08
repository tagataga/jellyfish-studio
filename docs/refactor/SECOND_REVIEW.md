# Jellyfish Studio 公开版 · 二审报告（SECOND_REVIEW.md）

> 审查方式：逐行通读 `web/js/piano-keyboard.js`、`audio-engine.js`、`midi-bridge.js`、`app.js`、`stage-module.js`、`demo-repertoire.js`、`sw.js`、`index.html`、`css/studio.css`（键盘/踏板/响应式段）、`scripts/*.py`、`.gitignore`，并对被删模块做全库引用检索。
> 一审中被标为 `[Binary]` / 未导出的 `audio-engine.js`、`stage-module.js`、`studio.css`、`staff-svg.js` 本轮均已实读，一审的「二审必查项」在此全部给出结论。
> 行号以当前 `jellyfish-studio-main/` 为准。

---

## 0. 结论速览（按严重度）

| # | 级别 | 结论 | 一审状态 |
|---|---|---|---|
| 1 | 🔴 发布阻断 | `web/assets/samples/` 与 `web/assets/demos/` 被 `.gitignore` 排除（`.gitignore:14-15`）。Cloudflare Pages 走 Git 构建时**线上没有任何采样与示范 MIDI**，钢琴静默退回合成音色、试听全部 404。 | 漏报（一审误判为「已在本地静态目录」） |
| 2 | 🔴 运行时崩溃 | `stage-module.js:16-17,207` 自带一份 `BASE_PATH/withBase`，PDF worker 路径依赖它。只删 `app.js` 里的不会崩，但若按一审「全局清除 `/piano` 前缀逻辑」顺手删掉 `withBase` 而不替换，`StageModule` 构造即 `ReferenceError`，整个演奏台不渲染。 | 漏报 |
| 3 | 🔴 运行时崩溃 | `app.js` 的 `bootstrap()`（`711-930`）无任何 try/catch，按顺序执行 `setupSettingsDialog → setupMobileSyncDialog → new StageModule`。先删 HTML 节点（`#settings-test-gdrive`、`#desktop-gdrive-snap-btn` 等）后删 JS，`addEventListener` on `null` 会直接中断后续初始化，演奏台、音频解锁、采样加载全部不执行。**HTML 与 JS 必须同一提交删除。** | 漏报 |
| 4 | 🔴 声音错误 | 踏板是 8 处调用点「后写覆盖」的单一布尔（`midi-bridge.js:143,162,211,231,247`、`stage-module.js:1301,1339` 等）。触屏锁定踏板时，示范曲停止 / 回放停止 / 抬 Space / 窗口失焦都会把音频踏板强制抬起，而 UI 仍显示已锁定。 | 漏报（一审只做了音符引用计数） |
| 5 | 🔴 粘键 | 同一 `pointerId` 二次 `pointerdown` 会直接覆盖旧集合（`piano-keyboard.js:551`），旧音的 `midiHoldCounts` 永不归零。鼠标 `pointerId` 恒为 1，只要漏掉一次 `pointerup`（窗口外松开）就会永久粘键。 | 漏报 |
| 6 | 🟠 UI 阻塞发声 | 一指双键的第 2 个音要等第 1 个音的全部同步监听跑完才发声：强制回流 `void wrap.offsetWidth`（`stage-module.js:1424`）、整棵五线谱 SVG 重建（`1450`）、和弦计算、读数写 DOM。随后 `_calcVelocity` 又读一次 `getBoundingClientRect`，构成写→读强制布局。 | 一审只推测了，未定位到这条链 |
| 7 | 🟠 加载期怪音 | 最近邻采样查找没有距离上限（`audio-engine.js:510-522`），三层交叉淡变只要各层有 ≥1 个样本就启用（`526-549`）。加载过程中 A0 可能用 C4 采样降 39 个半音播放（playbackRate≈0.1）。 | 漏报 |
| 8 | 🟠 几何契约错误 | 一审红线写「黑键高 60%」，实际 CSS 为 **63%**（`studio.css:2435`），JS 缝隙判定用 0.61（`piano-keyboard.js:469`）。三处数值不一致，纯数学重构若照抄 60% 会出现「看见黑键、按出白键」。 | 一审写错 |
| 9 | 🟠 离线失效 | 首次访问时 SW 尚未接管页面，采样请求绕过 SW 不入 `SAMPLE_CACHE`，断网冷启动无采样；且 JS/CSS 用 Stale-While-Revalidate，发版后可能新旧 ES 模块混跑（`does not provide an export named`）。 | 漏报 |
| 10 | 🟡 安全 | 内置 PDF.js 为 **3.11.174**，受 CVE-2024-4367（恶意 PDF 字体执行任意 JS）影响；公开站允许用户打开任意 PDF。 | 漏报 |

---

## 1. 全库检索抓漏 & 防误伤

### 1.1 一审事实校正

| 一审说法 | 实际情况 | 处置 |
|---|---|---|
| 音源「已在本地静态目录」 | 运行时确实只请求相对路径（无外链），但目录被 gitignore，仓库里根本没有文件；`mf` 来自第三方转存库 `daviddeborin/Piano-Sounds-High-Quality-`（`fetch_steinway_samples.py:16-19`），来源许可无法核实 | 资产入库前统一从爱荷华官网重转码，提前到 Task 1，不再是「可选」 |
| `setViewMode()` 清空 DOM 导致**永久粘键** | 不成立。`render()` 只清 DOM，`activePointers` / `midiHoldCounts` 保留，抬指时 `window.pointerup` 仍能正确释放。真实问题是：新 DOM 丢失高亮；布局变化后滑奏逻辑把指下的音换成别的键 | 仍需切换前 `releaseAllPointers()`，但定级降为视觉/误触问题 |
| iOS 切回后「彻底无声」 | 夸大。每次 `noteOn` 都会调用 `ensureContext()`（`audio-engine.js:149`）。真实缺口有两个：①只处理 `suspended`，不处理 iOS 的 `interrupted`；②触屏的 `pointerdown` 不是规范定义的用户激活事件（touch 要到 `pointerup`/`touchend` 才算激活），首触可能无声 | 自愈钩子要挂在 `pointerup`/`touchend`/`click`/`keydown` 上，状态判断改为 `!== "running"` |
| 防爆音「需核验」 | 已基本合格：`_fadeOutSingleVoice` 用指数斜坡 + 延迟 `stop()`（`641-660`），同键重击、单键 3 层上限都走淡出。缺的是：**全局复音上限**、`allNotesOff()`，以及「末级限幅」（现有压缩器阈值 -14dB、比率 4，不是限幅器） | Task 4 补齐即可，不必推倒重写 |
| 推荐 `cancelAndHoldAtTime` | Firefox 不支持该方法，直接调用会抛异常 | 必须做特性检测，降级为 `cancelScheduledValues` + `setValueAtTime(当前值)` |
| 力度分档 `pp<0.44 / ff>0.78` | 音频交叉淡变区间是 `0.36–0.54` 与 `0.72–0.88`（`526-549`），视觉分档与实际发声层不一致 | 统一到 `core` 常量：视觉分档取淡变中点 **0.45 / 0.80** |
| `--hit-y: 0~100%` 与 `0.65` 两种写法并存 | 单位不统一 | 统一为无单位 `0..1` |
| 一审 Task 6 验收「控制台 0 警告」 | 启动时 `loadLocalSamples` 在用户手势前创建 `AudioContext`，Chrome 必报 autoplay 警告 | 验收改为「0 error；autoplay 提示可接受」 |
| `_headers` 采样 `immutable` + 可选重转码 `mf` | 两者冲突：上线后再重转码，用户端 HTTP 缓存与 SW cache-first 永远拿不到新文件 | 采样路径带版本号 `assets/samples/v1/`，并在首发前定版 |

### 1.2 直接删除会导致运行时报错的隐蔽依赖（必须同一提交处理）

1. **`stage-module.js:16-17,207` `BASE_PATH/withBase`**：替换为 `new URL("../vendor/pdfjs/pdf.worker.min.js", import.meta.url).href`（迁移到 `ui/` 后相对层级改为 `../../vendor/...`）。
2. **`app.js` 的 `bootstrap()` 无容错**：删除 `setupSettingsDialog`、`setupMobileSyncDialog` 和对应 HTML 节点必须同步；新入口给每个 `setupX()` 包 try/catch + `console.error`，单个面板失败不连累演奏台。
3. **`app.js:508` `api.put("/api/settings")`**：删除 `api` 对象后，音色下拉框 change 时会 `ReferenceError`（启动时不报，用户一切换音色就崩）。改写 `localStorage`。
4. **`switchView()` 被删后**：`body.view-is-stage` 由 `index.html:17` 静态提供，必须保留（`studio.css:65,134,238,316,2686,2869` 的演奏台布局全部依赖它）；`switchView("stage")` 原本还负责一次 `syncDockCssHeight()`，删除后要由 `ResizeObserver` 接管。
5. **`stageMod.setScores(...)`**（`app.js:886,912`）：只保留 `localSessionScores` 分支；`_setScoreMode()`（`stage-module.js:1052-1062`）在无 PDF 时会自动打开 `db:` 第一本谱，请求 `/api/scores/{id}/file`，必须一并删除。
6. **`midi-bridge.js` 的 `DEMO_PERFORMANCES` 再导出**：`app.js` 只在 `renderOverview` 里用到，删除 overview 后要连同 import 一起删，否则只是死代码，不会报错。
7. **`studio.css` 中硬编码的顶栏高度**：`calc(100dvh - 82px - …)`（`2687`）、`- 72px`（`239`）、`- 40px`（`2870`）。82px 是「顶栏 + 换行的 nav」的高度，删 nav 后演奏台底部会空出约 40px。改为 `--topbar-h` 变量（由 `ResizeObserver` 写入）。

### 1.3 一审漏列的「后端 / 电钢专属」删除项

| 位置 | 内容 | 处置 |
|---|---|---|
| `stage-module.js:229-246,615-622` | 乐谱下拉的 `db:`（服务端曲库）与 `mount:`（本机挂载目录）分组 | 删除，只保留「本地打开」分组 |
| `stage-module.js:656-661,1070-1107` | `_syncLocalFilesToServer` → `POST /api/scores/upload` | 删除 |
| `stage-module.js:664-707,445-460` | IMSLP 浮窗请求 `/api/imslp/search` | 删除对话框；可选保留为纯外链按钮（直接打开 imslp.org 搜索页） |
| `stage-module.js:1362-1364` | 外接 MIDI 按 A0 翻页 | 删除（电钢专属） |
| `stage-module.js:1385-1391` | 外接 CC64 双踩翻页（`_lastPedalTapAt`） | 删除（电钢专属，一审只列了 A0） |
| `stage-module.js:1122` | `getDocument({ withCredentials: true })` | 删除该参数，同时加 `isEvalSupported: false`（CVE-2024-4367 缓解） |
| `audio-engine.js:671-702` | `playFeedback()`（只有 quiz / mobile 调用） | 删除 |
| `studio.css:2483-2496` | `.piano-key.is-correct/.is-wrong/.is-target`（Quiz 专用） | 随 `flashFeedback` 一起删 |
| `midi-bridge.js:2,94,119-121,170` | 「FP-30X」「已直连电钢」「无琴模拟模式」文案 | 改为中性文案（「MIDI 设备：xxx / 未连接」） |
| `index.html:14`、`manifest.webmanifest` | 标题与描述含「古典练琴工作室 / 识谱」 | 改为公开版定位 |
| `scripts/fetch_steinway_samples.py` | 第三方转存库来源 | 归档，不再使用 |
| `server.py:1224-1229` | 采样缓存头逻辑 | 迁移到 `web/_headers` |

### 1.4 误伤核查结论

| 一审建议删除 | 是否误伤保留功能 | 依据 |
|---|---|---|
| `library-module.js` | **不误伤**。演奏台乐谱架（`stage-module.js` 的 `#stage-score-stand`）是独立实现，本地 PDF 走 `URL.createObjectURL` → `pdfjsLib.getDocument`，不依赖 library。library 也设置了 `workerSrc`，但 stage 会自己兜底设置（`stage-module.js:206`）。需注意：stage 下拉里「Jellyfish 曲库」分组的数据来自服务端，删除后分组为空，需要改名 / 删除分组 | 已核 |
| MIDI 试听曲库 | **不误伤**。试听曲库 = `stage-module.js` 的 jukebox + `demo-repertoire.js` + `midi-bridge.playDemo`，与 library 无关。`renderOverview` 里另有一份重复的 demo 列表，随 overview 删除 | 已核 |
| `mobile.html` / `mobile-app.js` / `mobile.css` | **不误伤手机触屏适配**。它们是 Android「识谱 + 手账」伴侣 PWA（`mobile-app.js:3-5`），`index.html` 从未加载 `mobile.css`。主演奏台的手机适配分布在 3 处：① `studio.css` 的 `@media (max-width:720px)`（`2645-2846`）与 `@media (max-height:540px) and (orientation:landscape)`（`2849-2992`）；② `piano-keyboard.js:102-111,153-168` 的手机矮横屏高度与双排最小键宽；③ `index.html:5` 的 viewport | 已核 |
| `ipad.html` | **不误伤**。它只是服务端谱库列表页（全部是 `/api/scores` 链接） | 已核 |
| 清理 `studio.css` 死样式 | ⚠️ **高误伤风险**：①上述两个手机 `@media` 块里混有 `.main-nav/.nav-link/.kpi-row/.quiz-metrics-strip/.log-row` 规则，只能删单条规则，**严禁删整个 `@media` 块**；②与被删模块共用、必须保留的类：`.btn*`、`.studio-dialog`、`.dialog-*`、`.field-input*`、`.form-field*`、`.form-grid`、`.toggle-inline`、`.link-btn`、`.muted-note`、`.section-sub`、`.tabular`、`.is-active`；③`.score-*` 只删 `.score-row`，`score-stand-*`、`score-page-*`、`score-canvas-pair`、`score-select`、`score-zoom-cluster`、`score-bar-restore`、`score-empty-hint` 属于演奏台乐谱架；④`.imslp-*` 只删 `.imslp-box`（如保留外链按钮） | 已核 |
| `staff-svg.js` 的 `KEY_SIGNATURES` | 不能删，`renderStaffSvg` 内部依赖 | 已核 |

### 1.5 存储键与缓存全表

| 类型 | 键 | 来源 | 处置 |
|---|---|---|---|
| localStorage | `jellyfish_keyboard_zoom_v1`、`jellyfish_keyboard_mode_v1` | `piano-keyboard.js:28-29` | 保留，统一到 `prefs` 模块 |
| localStorage | `jellyfish_sample_manifest_v1` | `app.js:56` | 删除；新版启动时主动 `removeItem` 清理旧值 |
| localStorage | `fp30x_mobile_store_v1` | `mobile-app.js:12` | 随文件删除（与公开版域名不同，无需迁移） |
| sessionStorage | `jellyfish_just_refreshed`、`jellyfish_mobile_refreshed` | `app.js:202`、`mobile-app.js:998` | 删除 |
| Cache Storage | `jellyfish-shell-v25`、`fp30x-steinway-samples-v1` | `sw.js:8-9` | 新版改为 `jf-shell-<buildId>` + `jf-samples-v1`，`activate` 时清理旧前缀 |
| 新增 | `jf_prefs_v1`（单 JSON：音色/音量/缩放/模式/键位提示/滑奏/杠杆力度/一指双键/手势锁/A4/声场/力度区提示） | — | Task 10 |

---

## 2. 触控状态机与音频边缘 Bug（逐条）

> 格式：**现象** → 定位 → 根因 → 修法 →〔归属 Task〕

### A. 粘键（Stuck Notes）/ 踏板卡死

- **A1 pointerId 复用覆盖**（新）→ `piano-keyboard.js:551` → `activePointers.set` 前没有检查旧集合 → 先 `_handlePointerEnd(e.pointerId)` 再登记；轨道 `pointerdown` 时 `setPointerCapture`〔T7〕
- **A2 踏板多写者覆盖**（新）→ 见 §0 #4 → 控制器按来源仲裁：`depth = max(touchHold, touchLock, kbdSpace, midiCC64, demo, replay)`，`stopDemo/stopReplay` 只撤销自己来源的值〔T6〕
- **A3 演奏台悬浮踏板同样是单标量 pointerId，且没有生命周期释放**（新）→ `stage-module.js:971-1004` → 改为 `Set<pointerId>`，并在 `blur/visibilitychange/pagehide` 时释放〔T7〕
- **A4 停止示范 / 回放误伤用户手指**（新）→ `midi-bridge.js:356-361`、`stage-module.js:1302-1304`（按 `heldMidis` 全发 noteOff，包括用户正按着的键）→ 统一的 `Map<midi, Map<source, vel>>` 引用计数〔T6〕
- **A5 MIDI 设备拔出**（新）→ `midi-bridge.js:108-123` 没有处理断开 → 设备断开时释放 `midi:*` 来源的所有音和 CC64〔T8〕
- **A6 macOS ⌘ 组合键不发 keyup**（新）→ 按住 Z 再按 ⌘，松开 Z 时浏览器收不到 keyup → `Meta` keyup 时释放全部 `kbd:*` 来源〔T8〕
- **A7 Space 当踏板时，聚焦的按钮会被「点击」**（新，需真机验证）→ 鼠标点过工具栏按钮后按 Space，可能同时触发该按钮（比如切换键盘模式）→ 琴键加 `tabindex="-1"`；控件点击后 `blur()`；keyup 的 Space 也 `preventDefault`〔T8〕
- **A8 切后台 / 失焦**（一审已提）→ `visibilitychange(hidden)`、`pagehide`、`blur` 统一调用 `controller.panic()`：释放全部指针来源 + 暂停 transport + 抬起非锁定踏板〔T6/T7〕

### B. 一指双键边界抖动（鬼畜连击）

- **B1 缺迟滞**（一审已提）：同意施密特迟滞 + 45ms 邻键冷却。**补充**：百分比阈值必须加像素下限。手机 `dual88` 白键只有 13–26px，15% 只等于 2–4px，小于真实指腹抖动（3–6px）。建议 `enter = max(0.15·W, 4px)`、`exit = max(0.23·W, 7px)`；黑-白缝同理，`enter ≥ 3px`、`exit ≥ 6px`〔T7〕
- **B2 几何常量三处不一致**（新）：黑键高度 CSS 63% / JS 0.61 / 一审 60%；黑键宽 60%（`piano-keyboard.js:300`）。由 `core/keyboard-geometry.js` 导出唯一常量 `BLACK_H = 0.63`、`BLACK_W = 0.60`，视图把它们写成 CSS 变量 `--black-h`，CSS 只读不写〔T7〕
- **B3 一指双键两音力度不一致**（新）：次键力度按次键自身矩形算，拇指压在 F#/G 缝上时黑键容易打到 ff、白键只有 mf → 同一触点同一 `normY` → 同一力度（行程统一按白键全高归一）〔T7〕
- **B4 按下动画改变命中**（现状）：`.piano-key.is-active { transform: translateY(2px) }`（`studio.css:2472,2479`）配合 `elementFromPoint`，会在黑键下沿形成 2px 的命中漂移。纯数学命中后不再受影响，但视觉下沉必须放到内层 `__cap`，键根节点保持静止〔T7 / UI〕

### C. UI 重绘阻塞发声

- **C1 同一 pointerdown 内的发声串行化**（新，见 §0 #6）→ 处理顺序改成两段：①命中计算 + 力度计算（纯数学）→ ②循环调用 `audio.noteOn`（全部先发声）→ ③把视觉事件推进队列，在 `requestAnimationFrame` 里批量写 DOM〔T6/T7〕
- **C2 每个 noteon 都同步执行的重活**（新，坐实一审推测）：`_pulseJellyfish` 强制回流（`1424`）+ SVG `feGaussianBlur` 滤镜重绘；`_renderHistoryStaff` 整树重建（`1450`，noteoff 也会触发）；`_syncCaptureBar` 的 reduce；`app.js:536-538` 读数写 DOM。示范曲播放时每个音都要走这一整套〔T9〕
- **C3 CSS 层面的合成负担**（新）：每个键的 `::after` 用 `mix-blend-mode: screen`（`studio.css:2397`）；多处 `backdrop-filter`（顶栏、pill、踏板、dock）叠在频繁重绘区上方；`.jf-ambient-svg` 在演奏台 `opacity:0` 但 9s 无限动画仍在跑（`134-142`）→ 写入 UI 性能预算（见 `UI_HANDOFF.md`）〔UI〕
- **C4 后台 tab 的示范调度**（新）：`setInterval` 在后台被节流到 1s，回到前台时 `setTimeout` 集中爆发 → transport 在 `hidden` 时自动暂停〔T8〕

### D. iOS Safari 解锁 / 内存

- **D1 状态判断**：`ensureContext` 只 resume `suspended`（`audio-engine.js:149`）→ 改为 `state !== "running"`，并监听 `onstatechange`〔T5〕
- **D2 首触激活语义**：触屏的 `pointerdown` 不是激活事件 → 在 `pointerup/touchend/click/keydown` 上都挂 `audio.resume()`；推荐加一个「轻触进入演奏台」启动层（一次 click 内完成 resume + 播放 1 帧静音 buffer），也能借此提示静音开关〔T5〕
- **D3 静音拨片**（新）：iOS 静音开关会把 Web Audio 静掉 → 在支持的环境设置 `navigator.audioSession.type = "playback"`（特性检测）〔T5〕
- **D4 PCM 内存**（一审已提，补充两项更有效的手段）：①**采样转单声道**——引擎本来就逐声部用 `StereoPanner` 做声像，立体声采样有一半冗余，转单声道直接让 PCM 内存和下载体积减半；②`mf` 尾韵裁到 ≤6s 并淡出（与 `pp/ff` 一致）；③去掉 `arr.slice(0)` 的整份拷贝（`319`）；④解码失败后 `_pendingRawBuffers` 会一直持有原始 MP3，需要设上限。粗估（单声道、48kHz）：完整三层约 150MB；移动端精简档（`mf` 30 锚点 + `pp/ff`）约 90MB〔T1/T5〕
- **D5 加载期远距离变调**（新，见 §0 #7）→ 每层最近邻距离 ≤3 个半音，否则该层不参与混合；三层都没有可用样本时退回合成音〔T4〕
- **D6 `decodeAudioData` 并发**：当前 6 路（`308`）→ ≤4 路，分波次解码〔T5〕

### E. 外部链接与资产风险

- **E1 运行时没有外链**：采样、MIDI、PDF.js 都是同源相对路径 ✅；IMSLP 只是 `target=_blank` 外链 ✅。
- **E2 构建期外链**：`raw.githubusercontent.com`（第三方仓库，可能被删或改）、`theremin.music.uiowa.edu`（靠正则抓 HTML，页面结构一变就失效）→ 资产生成一次后入库；**Cloudflare 构建命令里禁止跑 `scripts/`**〔T1〕
- **E3 清单写死不一致**（新）：`app.js:67-70` 的锚点含 22（B♭0），`fetch_steinway_dynamics.py:50-54` 不含 22，并且缺档时会替换成相邻音名 → 必然出现 404 → 清单由脚本扫描磁盘生成〔T1〕
- **E4 许可**：Iowa MIS 可自由使用（建议署名）；ASAP（源自 MAESTRO）为 CC BY-NC-SA 4.0，公开站必须保持非商业并署名；`daviddeborin` 转存库来源无法核实 → 弃用〔T1/T11〕

### F. 其他

- **F1 SW 首访不缓存采样 + 混版本**（§0 #9）：`activate` 后后台补缓存 `manifest.json` 中的全部采样；JS/CSS/HTML 改为 network-first，缓存名带 buildId；`sw.js` 自身 `no-cache`〔T11〕
- **F2 PDF.js CVE-2024-4367**：最小改动是 `getDocument({ data, isEvalSupported: false })`；有余力再升级到 4.x legacy build〔T2〕
- **F3 自我 XSS**：PDF 文件名、IMSLP 查询词直接拼进 `innerHTML`（`stage-module.js:250,685`）→ 改用 `textContent` 或 `<option>` 构造〔T2〕
- **F4 回放功能被一审遗漏**：「回放刚才的演奏」（`stage-module.js:1314-1347`）也是逐事件 `setTimeout`，并直接调用 `audio.setSustain` 绕过总线 → 并入统一 transport（与示范、本地 MIDI 共用调度器）〔T8〕
- **F5 和弦在踏板下越积越多**（新）：`sustainedMidis` 在踏板抬起前只增不减，示范曲（踏板密集）播放时和弦名会变成一串音名 → 识别窗 = 按住的音 + 最近 1.2s 内起音的延音；单音（♯）与和弦（♭）的拼写不统一，需统一〔T9〕
- **F6 Blob URL 泄漏**：`localSessionScores` 的 `createObjectURL` 从不 revoke → 关闭或替换时 `revokeObjectURL`〔T9〕

---

## 3. UI 美化方案

完整视觉规范（配色系统、键盘光影、踏板、和弦浮层、乐谱台、MIDI 试听控制栏、手机横屏布局、动效与性能预算）已并入 `UI_HANDOFF.md` 第四～六章，与安全边界契约放在同一份文件中，方便 UI 对话单独加载。

---

## 4. 追溯表：隐患 → 落地 Task（全部覆盖，无遗漏）

| 本报告条目 | 落地位置 |
|---|---|
| §0#1 资产被 gitignore | T1-5 |
| §0#2 / §1.2-1 `withBase` | T2-3 |
| §0#3 / §1.2-2 bootstrap 无容错 | T2（原子提交）+ T2-2 try/catch |
| §0#4 / A2 踏板多写者覆盖 | T6-3 |
| §0#5 / A1 pointerId 复用 | T7-3 |
| §0#6 / C1 UI 阻塞发声 | T6-4 |
| §0#7 / D5 加载期远距离变调 | T4-4 |
| §0#8 / B2 黑键几何常量 | T7-1 |
| §0#9 / F1 SW 首访与混版本 | T11-1 |
| §0#10 / F2 PDF.js CVE | T2-3 |
| §1.1 `mf` 来源与重转码 | T1-2、T1-4 |
| §1.1 模式切换释放 | T7-3 |
| §1.1 iOS `interrupted` / 首触激活 | T5-3、T5-4 |
| §1.1 复音上限 / allNotesOff / 末级限幅 | T4-1、T4-3、T4-5 |
| §1.1 `cancelAndHoldAtTime` 特性检测 | T4-5 |
| §1.1 力度分档统一 0.45 / 0.80 | T4-6 |
| §1.1 `--hit-y` 统一 0..1 | T7-5 |
| §1.1 「0 警告」验收调整 | T10 验收 |
| §1.1 immutable 与版本化路径 | T1-2（`v1/`）、T11-2 |
| §1.2-3 `api.put` | T2-2 |
| §1.2-4 `view-is-stage` 与 `syncDockCssHeight` | T2-1、T2-2、T10-1 |
| §1.2-5 `setScores` / `_setScoreMode` | T2-3 |
| §1.2-6 `DEMO_PERFORMANCES` import | T2-2 |
| §1.2-7 顶栏硬编码高度 | T3-3、T10-1 |
| §1.3 db/mount、上传、IMSLP、A0、CC64 翻页、`withCredentials` | T2-3 |
| §1.3 `playFeedback`、`flashFeedback`、文案 | T2-4 |
| §1.3 `.is-correct` 等 Quiz 样式 | T3-2 |
| §1.3 标题与 manifest、`server.py` 缓存头 | T11-2、T11-3 |
| §1.3 弃用第三方采样脚本 | T1-4 |
| §1.4 CSS 误伤防护（`@media` 与共用类白名单） | T3-1 |
| §1.4 保留 `KEY_SIGNATURES` | T2「不做」 |
| §1.5 旧存储键与缓存清理、prefs 迁移 | T2-2、T10-2、T11-1 |
| A3 悬浮踏板 `Set<pointerId>` 与生命周期 | T7-3 |
| A4 停止示范 / 回放误伤用户手指 | T6-2 |
| A5 MIDI 设备断开 | T8-1 |
| A6 macOS ⌘ keyup | T8-1 |
| A7 Space 误触聚焦按钮 | T7-5（`tabindex`）、T8-1 |
| A8 切后台与失焦 `panic()` | T6-5 |
| B1 迟滞阈值 + 像素下限 | T7-1 |
| B3 双键力度一致 | T7-1 |
| B4 下沉动画放到内层 | T7-5、UI_HANDOFF R2 |
| C2 每个 noteon 的同步重活 | T6-4（dock 读数）、T9-2（舞台） |
| C3 CSS 合成负担 | UI_HANDOFF R4、§4.4、§4.11（UI 阶段） |
| C4 后台 transport 暂停 | T8-2 |
| D1 / D2 / D3 解锁、激活与静音开关 | T5-3、T5-4 |
| D4 单声道、尾韵裁剪、去拷贝、pending 上限 | T1-2、T5-2 |
| D6 解码并发 ≤4 | T5-1 |
| E2 构建期外链 | T1（资产入库）、T11-4 |
| E3 清单由脚本生成 | T1-3 |
| E4 许可与署名 | T1-4、T10-3、T11-4 |
| F3 `innerHTML` 自我 XSS | T2-3 |
| F4 回放并入 transport | T8-2 |
| F5 和弦识别窗与拼写 | T9-1 |
| F6 Blob URL 回收 | T9-3 |
