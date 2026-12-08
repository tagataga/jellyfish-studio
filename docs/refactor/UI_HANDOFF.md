# Jellyfish Studio · UI 交接单（UI_HANDOFF.md · 定稿 v3）

> **前置门禁**：`TASKS_REFACTOR.md` 的 T1–T11 全部验收通过后，才能开始视觉翻新。
> **核心原则**：视觉可以整体换新，但触控延迟、一指双键精度、半踏板手感、零爆音，以及 iPhone/iPad Safari 稳定性不得出现任何回退。
> **UI 工作的可改范围**：`web/css/*`、`web/index.html`，以及 `web/js/ui/*` 中纯渲染相关的代码。新增或删除静态文件时，只允许同步修改 `web/sw.js` 的 `REL_ASSETS` 与 buildId。`web/js/core/*` 只读。
> **执行方式**：`node scripts/handoff.mjs start UN` 后，在 Antigravity 中选用内置 Claude Sonnet（需 Google AI Pro / Ultra；没有时用默认 Gemini 模型），输入 `/jf-ui-step UN`，按 §七 的 U1–U7 单步推进，一次会话一步；执行规则见同目录 `UI_RULES.md`（技能会要求显式读取）。执行方结束后 `handoff finish UN` 代为提交，并自动截图、验收与审查。

---

## 一、红线契约（不可触碰）

### R1 键盘几何（以 `core/keyboard-geometry.js` 为唯一来源）
- 音域 MIDI 21–108，共 52 白键 + 36 黑键。`zoom` 模式白键长宽比为 4.85；`dual88` 模式上排 29 白键（C4–C8）、下排 23 白键（A0–B3），下排左侧留 6 个白键宽的踏板区，两排白键等宽。
- 黑键宽 = 白键宽 × **0.60**，黑键高 = 排高 × **0.63**（一审写的 60% 是错的）；偏移量 C# −0.075、D# +0.075、F# −0.095、G# 0、A# +0.095。CSS 只能读取 `var(--black-h)`，禁止自己写死数值。
- 迟滞阈值、像素下限、45ms 冷却、力度曲线都在 core 中定义，UI 不得复制，也不得修改。

### R2 键与轨道的盒模型
- 键根节点 `.piano-key` 的 `left/top/width/height` 由视图按几何写入。CSS 不得覆盖这四项，不得给它们加 `transition`，不得给键根节点加 `margin`、`transform` 或 `zoom`。
- `.piano-track`、`.piano-mount`、`.piano-scroller` 及其所有祖先节点禁止使用 `transform`、`zoom`、`scale`、`filter`、`perspective`。这些属性会让 `clientX` 到轨道坐标的换算失真。`.piano-track` 禁止加 `padding` 和 `border`。
- 按压下沉、光影、材质只能写在键内部的 `.piano-key__cap / __lip / __glow / __label` 层上，这些层一律 `pointer-events: none`。
- 安全区留白（`env(safe-area-inset-*)`）只能加在 `.piano-scroller` 或更外层，不能加在 `.piano-track` 上。

### R3 多点触控与防误触
- `.piano-single-shell / .piano-dual-shell / .piano-track / .dual-ped-btn / .sustain-pedal-btn / .piano-minimap` 必须永久保留 `touch-action:none; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none;`。
- 所有装饰层、全屏氛围层、`#toast-host`、渐隐遮罩、关闭状态的弹窗一律 `pointer-events:none`，且不得覆盖在键盘区上。
- 禁止把琴键或踏板的 `pointerdown` 改成 `click`；禁止在 pointer 回调中新增布局读取；禁止删除 `panic()` / `releaseAllPointers()` 的任何调用点。
- 琴键保持 `tabindex="-1"`；需要焦点环的只有控件，键盘本身不显示焦点环。

### R4 音频与渲染隔离
- `audio.resume()` 必须在用户手势调用栈内同步执行，禁止放进 `setTimeout`、`await` 或动画回调之后。
- 响应 `key:visual / chord:change / transport:progress` 的样式变化只能改 `transform`、`opacity`，以及单个键内部的局部背景。禁止整树重建，禁止实时 `filter: blur()`、`backdrop-filter`、`mix-blend-mode`。

### R5 DOM 挂载点（可以移动或包一层容器，不得删除或改名）
`#view-stage`、`#piano-dock`、`#piano-minimap`、`#piano-keyboard-mount`（直接父级 `.piano-scroller` 保持 `overflow-x:auto`）、`#stage-staff-mount`、`#stage-score-pages`、`#toast-host`、`#settings-dialog`（「设置 / 关于」弹窗，沿用原代码 ID），以及 `ui/app.js` 顶部 `MOUNTS` 常量中列出的其他挂载点。

### R6 五线谱导出契约
`ui/export-utils.js` 的打印样式依赖以下 SVG 类名，禁止重命名或删除：`.staff-line .staff-barline .staff-barline--measure .staff-brace .staff-clef-stroke .staff-clef-fill .staff-ledger .staff-stem .staff-notehead .staff-accidental .staff-active-halo`。屏幕配色只能通过外部 CSS 覆盖。

### R7 署名可见
「设置 / 关于」中必须能看到：Iowa MIS（Steinway B）、ASAP Dataset（CC BY-NC-SA 4.0，非商业）、PDF.js（Apache-2.0）、代码 MIT。试听曲库抽屉的底部也要保留一行 MIDI 署名。

---

## 二、黄灯区（可以深度美化，但有约束）

| 组件 | 允许 | 约束 |
|---|---|---|
| 单键按压 | `__cap` 下沉 ≤1.5px、内阴影、底部光晕、触点光线 | 按下过渡 ≤30ms，抬起 ≤120ms；只动 `transform/opacity` |
| 踏板 | 拟物黄铜、液位、半踏板刻度 | 深度只绑定 `--pedal-depth`；纵向拖拽不能被拦截；热区 ≥44×44px |
| 全景导览条 | 配色、滑块样式 | 必须是独立的一行，不得覆盖在 `.piano-scroller` 上 |
| Dock / HUD | 胶囊化、折叠到「⋯」菜单 | `#piano-dock` 必须能被 ResizeObserver 观测；禁止写死高度 |
| 实时大谱表 | 线色、符头色、当前音光晕 | 不得改动 R6 类名 |
| 乐谱台工具条 | 浮动胶囊、空闲时变暗 | 画布上方禁止使用 `backdrop-filter`，改用实色半透明背景 |

## 三、绿灯区（完全放开）
品牌与氛围（水母线条只在待机时出现）、顶栏、和弦浮层排版、试听曲库抽屉、设置 / 关于弹窗、Toast、加载进度、启动层「轻触进入演奏台」（T5 建立，含 iOS 静音开关提示；其 click 处理必须保持同步解锁，不得改成动画结束后再调用）、空状态插画、深 / 浅乐谱纸主题。

---

## 四、视觉方案：「夜间音乐厅 · 乌木与象牙」

### 4.1 设计原则
1. **琴是主角**：界面中只有一种强调色（黄铜），只用在「正在发生」的东西上：按下的键、踩下的踏板、播放中的曲目。
2. **材质点到为止**：象牙和乌木只用 2–3 层渐变加 1 道高光；不用噪点贴图，也不用实时模糊。
3. **光表示力度**：力度用光的强度和色温来表达（冷月光 pp → 暖象牙 mf → 琥珀 ff），不另加数字和图标。
4. **零抖动**：任何状态切换都不引起布局变化。数字一律 `tabular-nums`，和弦区宽度固定。

### 4.2 配色 Token（写入 `css/tokens.css`）
```css
:root {
  /* 舞台：暖中性近黑，避免偏蓝的「科技感」 */
  --c-bg-0:#0B0C0E; --c-bg-1:#121418; --c-bg-2:#1A1D22; --c-line:rgba(236,232,225,.08); --c-line-2:rgba(236,232,225,.16);
  --c-text:#ECE8E1; --c-text-2:#A9A39A; --c-text-3:#6F6A63;            /* text-3 只用于辅助标签 */
  /* 唯一强调色：黄铜 */
  --c-brass:#C8A46A; --c-brass-hi:#E2C48E; --c-brass-soft:rgba(200,164,106,.16);
  /* 力度三档（与 VELOCITY_TIERS 对应） */
  --c-vel-pp:#8FB8D8; --c-vel-mf:#F3E6CC; --c-vel-ff:#E0A458;
  --g-vel-pp:rgba(143,184,216,.55); --g-vel-mf:rgba(243,230,204,.50); --g-vel-ff:rgba(224,164,88,.60);
  /* 示范来源（data-src="demo"）使用冷色描边，与用户弹奏的暖色填充区分 */
  --c-demo:#8FB8D8;
  /* 象牙与乌木 */
  --ivory-1:#F6F2E8; --ivory-2:#EEE8DA; --ivory-3:#DCD3C1; --ivory-lip:#C9BEA8; --ivory-gap:rgba(20,18,15,.38);
  --ebony-1:#2B2B2E; --ebony-2:#16161A; --ebony-3:#0D0D10; --ebony-bevel:rgba(255,255,255,.10);
  /* 乐谱纸 */
  --paper:#F3EEE3; --ink:#1C1B19; --paper-dark:#1B1A18; --ink-dark:#D9D3C7;
  /* 状态 */
  --c-ok:#7FB28A; --c-err:#D9786C;
  /* 形状与动效 */
  --r-1:6px; --r-2:10px; --r-pill:999px;
  --ease-out:cubic-bezier(.22,1,.36,1); --t-press:30ms; --t-release:110ms; --t-ui:160ms;
}
```
对比度：`--c-text` 和 `--c-text-2` 在 `--c-bg-0/1` 上均 ≥7:1；黄铜文字 ≥7:1；`--c-text-3` 约 3.6:1，只能用于非关键标签。

### 4.3 字体
- UI：`-apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif`。不加载网络字体（离线优先，控制体积）。
- 和弦与力度记号：`"Iowan Old Style", Georgia, "Noto Serif SC", serif`；力度记号 *pp mf ff* 使用斜体加粗衬线，模仿乐谱排版。
- 字号只用 4 级：11 / 13 / 15 / 28–44px（和弦，用 `clamp` 自适应）；数字一律 `font-variant-numeric: tabular-nums`。

### 4.4 虚拟键盘
**分层结构**（键根节点保持静止，所有视觉都在内层）：
```html
<button class="piano-key piano-key--white" data-midi="60" data-active="0" tabindex="-1">
  <span class="piano-key__cap"><span class="piano-key__glow"></span><span class="piano-key__touch"></span></span>
  <span class="piano-key__lip"></span><span class="piano-key__label">C4</span><span class="piano-key__hint"></span>
</button>
```
- **白键（象牙）**：`__cap` 用纵向三段渐变 `--ivory-1 → --ivory-2 (85%) → --ivory-3`；右侧 1px `--ivory-gap` 缝线（用 `inset` 阴影实现，不加 border）；顶部 6px 内阴影模拟键槽；`__lip` 是底部 4px 的 `--ivory-lip` 前沿条，代表键的厚度。
- **黑键（乌木）**：`--ebony-1 → --ebony-2 (70%) → --ebony-3`；左右各有 1px `--ebony-bevel` 斜面高光，顶面有一道 18% 高度的弱反光；外投影 `0 4px 8px rgba(0,0,0,.5)` 是静态的，不随按压变化。
- **按压下沉**：`[data-active="1"] .piano-key__cap { transform: translateY(1.5px) }`（黑键为 1px），`__lip` 用 `scaleY(.35)` 压扁，顶部内阴影加深（预先画在 `__cap::before` 上，按下时只切换 opacity）。按下 `--t-press`，抬起 `--t-release`，模拟琴键回弹略慢的手感。
- **力度光效**：`__glow` 是底部向上的椭圆辉光，颜色取 `data-vel-tier` 对应的 `--g-vel-*`，强度 `opacity: calc(.3 + var(--hit-vel) * .7)`；`__touch` 是一条 2px 的柔光线，用 `transform: translateY(calc(var(--hit-y) * 100%))` 定位到落指位置，160ms 内淡出，让用户看到「我按在了哪里」。
- **来源区分**：`[data-src="demo"]` 只显示冷色内描边与辉光，不下沉；`mix` 状态（示范和用户同按）同时显示描边和下沉。
- **力度区提示**（设置中可开关，默认在首次使用的 30 秒内显示）：白键左缘用两个 2px 刻点标出 `--zone-mf-y` 与 `--zone-ff-y`（由视图根据几何写入），透明度 .25，帮助用户学会「越靠外沿越响」。
- **中央 C**：只在 `__lip` 上方放一个 4px 黄铜圆点，不给整键染色。音名标签只在 C 键显示，11px，颜色 `--c-text-3`；电脑键位提示用黄铜描边的小胶囊。
- **禁止**：`mix-blend-mode`、按键的 `filter`、整键背景色闪变、对 `box-shadow` 做动画（阴影一律预先画好，只切换 opacity）。

### 4.5 踏板
- **双排内置踏板**：黄铜踏板剖面造型（底部圆角 14px、顶部 4px），内部有一个液位层 `transform: scaleY(var(--pedal-depth)); transform-origin: bottom`，颜色从 `--c-brass-soft` 过渡到 `--c-brass`；侧面两道细刻线标出 `PEDAL_ZONES` 的 0.15 与 0.75，中间段用斜纹表示「半踏板区」。花体 *Ped.* 字样在踩下时由 `--c-text-2` 变为 `--c-brass-hi`。
- **锁定**：锁定按钮是 32×32 的小圆钮；锁定后踏板外环变成黄铜实线、液位填满并叠加 45° 细斜纹，与「按住」状态区分开。
- **单排悬浮踏板**：胶囊造型，最小 112×44px（手机横屏 96×40），视觉语言与上面一致。
- **反馈**：踩下与抬起只改液位和颜色，不弹 Toast、不晃动。

### 4.6 实时和弦浮层
- 位置：演奏台左上；在乐谱剧场模式下缩为左下角的一枚小徽章。
- 结构：主行显示和弦名（衬线 28–44px，例如 `D♭maj7`），转位低音以 `/F` 的形式用 60% 字号和 `--c-text-2` 显示；副行用 13px 列出音名；右侧是 *pp mf ff* 三个力度记号，当前档位按 `--c-vel-*` 点亮。
- 稳定性：容器 `min-width: 7em; contain: layout paint;`；和弦切换用 120ms 的 opacity 交叉淡入淡出；全部松开后和弦保持 1.2 秒，再淡到 40% 不透明度（不要跳回品牌字样，以免闪烁）。
- 当识别结果只是若干音名的列表时，降级为 `--c-text-2` 小字显示，不占用主行的大字。

### 4.7 虚拟乐谱台
- **实时大谱表**（演奏台中央）：画在深色玻璃底上，谱线 `rgba(236,232,225,.32)`，符头 `--c-text`，当前音光晕 `--c-brass`；底部采集条：左侧 `12 beats · 31 notes`（tabular 数字），右侧四个 28px 的图标按钮（回放 / MID / PDF / 清空）。
- **PDF 乐谱架**：暖色纸面 `--paper`，静态投影 `0 1px 0 rgba(0,0,0,.4), 0 16px 40px rgba(0,0,0,.35)`；双页之间用 8px 的书脊阴影渐变；提供「夜间纸」选项：纸面 `--paper-dark` 加 `filter: invert(.88) hue-rotate(180deg)`，只作用在静态画布上（翻页时才重绘，不在弹奏热路径中）。
- **工具条**：底部居中的浮动胶囊，背景 `rgba(18,20,24,.92)` 实色；3 秒无操作后变暗到 35%，轻触恢复；从左到右依次是文件、页码 `P.12–13 / 40`、缩放、1P/2P、键盘模式、收起、关闭。
- **空状态**：1px 虚线框加一个乐谱图标，文案「拖入或选择 PDF · MIDI」；拖拽悬停时虚线变为黄铜色。

### 4.8 MIDI 试听控制栏（Transport）
- 用一条控制栏取代原来的「Demo」pill 和「停止示范」按钮：`[▶/❚❚] [■] 曲名（单行省略号）· 作曲家 ─────●──── 1:23 / 6:40 · ♩100% · ≡曲库`。
- 进度条：轨道 3px，`--c-line-2` 底色加黄铜填充，拖动热区高 24px；拖动期间时间数字实时跟随，松手后才 seek。
- 速度：50–150% 步进 5%，点击中间的数字恢复 100%。
- 曲库抽屉：从右侧滑出（手机为底部弹出）；每项显示作曲家（小型大写字母）、曲名、时代与时长；正在播放的一项用静态黄铜圆点标记（不做循环动画）；底部固定一行 ASAP 署名，以及「＋打开本地 MIDI」。
- 播放时琴键按 `data-src="demo"` 规则显示冷色描边，用户可以一边听一边跟弹。

### 4.9 布局与响应式
| 场景 | 结构（自上而下） | 规则 |
|---|---|---|
| 桌面 ≥1080 | 顶栏 48 → HUD（和弦 · transport · 工具 pill）→ 舞台（大谱表 / 乐谱）→ dock 条 36 → 导览条 18 → 键盘 | HUD 内容最大宽度 1460px 居中 |
| 平板横屏 | 同桌面；顶栏可在纯享模式隐藏 | 键盘高度上限为视口的 48% |
| **手机横屏**（高 ≤540） | HUD 36（和弦徽章 + 紧凑 transport + ⋯）→ 舞台（可收缩到 0）→ 导览条 14 → 键盘 ≥185 | dock 条并入 HUD 的「⋯」菜单；舞台高度 <96px 时自动隐藏大谱表，只保留和弦；乐谱台强制 1P；左右使用 `max(12px, env(safe-area-inset-*))` 留白 |
| 手机竖屏 | 顶栏 44 → 和弦 → 大谱表 → 键盘（dual88 推荐） | 首次进入时提示「横屏体验更佳」，只提示一次 |
- 所有高度都来自 `--topbar-h`、`--dock-total-h` 等变量，不得写死。触控热区 ≥44×44px（手机横屏的次要按钮可放宽到 36px）。

### 4.10 动效
- 时长只用 3 档：按压 30ms、回弹 110ms、界面 160ms；曲线统一用 `--ease-out`；只对 `transform/opacity` 做动画。
- 弹奏期间禁止无限循环动画。水母品牌线条只在待机超过 10 秒后才缓慢浮现，开始弹奏后 200ms 内淡出；脉冲频率 ≤4Hz。
- 用户开启 `prefers-reduced-motion` 时：取消下沉与辉光的渐变过渡，直接切换状态。

### 4.11 性能预算（违反任何一条都视为红线回退）
- 每个 noteOn 的视觉更新在主线程上 ≤1ms，且不触发强制布局。
- 屏幕上同时存在的 `backdrop-filter` ≤2 处，键盘、乐谱画布和大谱表上方为 0。
- 88 个键加上内部图层，DOM 节点 ≤700；键内图层不使用 `will-change`（避免一次生成 88 个合成层），只在 `.piano-track` 上开一个合成层。
- 新增 CSS ≤40KB，不新增任何图片资源（材质全部用渐变实现）。

---

## 五、接口速查（UI 只消费这些）

**DOM 属性**：`.piano-key[data-active="0|1"][data-vel-tier="pp|mf|ff"][data-src="user|demo|mix"]`；`#piano-dock.is-dual88 / .is-collapsed`；`.dual-ped-btn.is-down`、`.dual-ped-lock.is-active`。

**CSS 变量**（由 JS 写入，UI 只读）：
- 热路径（按键 / 踏板时写）：`--hit-vel`（0..1）、`--hit-y`（0..1）、`--pedal-depth`（0..1）。
- 几何快照刷新时由 `ui/keyboard-view.js` 写在每个 `.piano-track` 上（T7）：`--white-key-w`、`--key-h`、`--black-h`（px），`--zone-mf-y`、`--zone-ff-y`（0..1，力度区分界的纵向位置）。
- 布局（单一 ResizeObserver，T10）：`--dock-total-h`、`--topbar-h`。

**键内 DOM 分工**：T7 只建 `.piano-key__cap` 并做最小样式适配；U2 在此基础上补齐 `__glow / __touch / __lip / __label / __hint`。

**事件**（`EventBus`，经 rAF 合批派发）：

| 事件 | Payload | 用途 |
|---|---|---|
| `key:visual` | `{ midi, active, vel, tier, normY, src }` | 键高亮（视图内部已经消费，UI 一般不需要直接订阅） |
| `pedal:change` | `{ depth, locked, sources }` | 踏板液位与锁定状态 |
| `chord:change` | `{ symbol, root, quality, bass, pcs, midis }` | 和弦浮层 |
| `transport:state` | `{ status, kind:"demo\|file\|replay", id, title, composer, durationSec, tempo }` | 控制栏状态 |
| `transport:progress` | `{ currentSec }` | 进度条（rAF 节流） |
| `audio:status` | `{ state, loaded:{pp,mf,ff}, total, readyRatio, tier }` | 加载进度、iOS 解锁提示 |
| `capture:update` | `{ beats, notes }` | 大谱表采集条 |
| `layout:dock-resized` | `{ height, mode }` | 舞台与 PDF 重排 |

---

## 六、合并前回归自检
- [ ] Performance 录制 5 秒快速滑奏：没有 Forced reflow，帧率 60fps；每个 noteOn 的样式工作 ≤1ms。
- [ ] 在白-白缝、黑-白缝按住轻晃：双音准确且不连击（桌面 `zoom` 与手机 `dual88` 都要测）。
- [ ] 同一个键从顶部轻触到外沿重按，pp→mf→ff 的听感与光效一致；一指双键的两个音力度相同。
- [ ] 半踏板纵向拖拽：液位与音频同步；锁定后停止示范 / 抬 Space / 切换窗口，踏板仍保持锁定。
- [ ] 多指按住时切 `zoom↔dual88`、切后台、锁屏后返回：0 粘键，且首下按键即响。
- [ ] 播放 Ondine 时操作 UI、缩放键盘、翻乐谱：节拍不漂、无爆音；暂停 / 拖进度 / 变速后无残音。
- [ ] 三和弦、七和弦、转位和弦识别稳定不闪；导出的 `.mid` 与白底 A4 `.pdf` 正常。
- [ ] 桌面、iPad 横竖屏（含主屏 PWA）、手机矮横屏（含刘海与 Home 指示条区域）无遮挡；「关于」中署名完整可见。

---

## 七、执行拆分（U1–U7）

> 每步单开一个会话，改动留在工作区，由 handoff 代为提交 `UN: <标题>`。本节进度表由 `scripts/handoff.mjs` 维护，执行代理不要改。
> **放行规则**（由 `handoff finish UN` 自动判定）
> - **U1–U6**：`node scripts/verify.mjs` 全部通过（红线自检 + `node --check` + `node --test` + smoke + `ui-budget.mjs` 的 §4.11 预算 + B1 新增 CSS ≤40KB / 不新增图片），且自动审查（Codex 只读会话，与执行方不同模型）无严重问题 → 「已验收」，直接进入下一步。改动前后截图（1280×800 与 915×412）由 handoff 自动生成在 `.handoff/UN/screens/`，随审查包交审查方比对。表中「验收重点」里涉及真机、听感、触控的部分归入 U7。
> - **U7 是里程碑 M4**：`handoff milestone M4` 先跑三种浏览器的 smoke 与预算探针，再按 §六 逐条在真机上确认，全部通过后才「已验收」。

| 步 | 内容 | 依据 | 主要涉及 | 验收重点 |
|---|---|---|---|---|
| U1 | Token 与字体基座：新建 `css/tokens.css` 并在 `index.html` 中先于其他样式表引入；同步加入 `sw.js` 的 `REL_ASSETS` 并更新 buildId；现有样式中的颜色改为引用 token（只换值，不动布局）；字体栈与 4 级字号 | §4.2–4.3 | `css/*`、`index.html`、`sw.js` | 整体换色后布局零变化；离线冷启动不缺样式 |
| U2 | 琴键材质与按压：在 T7 已有的 `__cap` 基础上，于 `ui/keyboard-view.js` 渲染部分补齐 `__glow/__touch/__lip/__label/__hint`；象牙与乌木、下沉、力度光效、来源区分、力度区提示、中央 C | §4.4、R1–R3 | `css/*`、`ui/keyboard-view.js`（仅 DOM 模板） | §六 第 1–3 项；DOM ≤700 |
| U3 | 踏板：双排内置踏板液位与刻度、锁定态、单排悬浮踏板 | §4.5 | `css/*`、相关 `ui/*` 模板 | §六 第 4 项；热区 ≥44px |
| U4 | HUD 信息层：实时和弦浮层、Transport 控制栏、试听曲库抽屉 | §4.6、§4.8、R7 | `css/*`、`index.html`、`ui/app.js`、`ui/stage-view.js` 中的渲染部分 | §六 第 6–7 项；和弦切换无抖动 |
| U5 | 虚拟乐谱台：实时大谱表配色、PDF 乐谱架、工具条、空状态、夜间纸 | §4.7、R6 | `css/*`、`ui/stage-view.js` 渲染部分 | §六 第 6–7 项；导出 PDF 仍为白底 |
| U6 | 布局与动效：§4.9 响应式表、`--topbar-h/--dock-total-h` 全变量化、§4.10 动效与 reduced-motion；绿灯区杂项（顶栏、设置 / 关于、Toast、加载进度、启动层「轻触进入演奏台」、品牌氛围），清除这些部件残留的旧样式 | §4.9–4.10、§三 | `css/*`、`index.html` | §六 第 5、8 项；启动层点击后首音即响 |
| U7 | **里程碑 M4**：真机全量回归，§六 全部项 + §4.11 性能预算逐条核对，只修小问题；大问题记入下方遗留问题 | §六、§4.11 | 视问题而定 | 全部勾选（人工） |

**进度表**

| 步 | 状态 | commit | 备注 |
|---|---|---|---|
| U1 | 未开始 | | |
| U2 | 未开始 | | |
| U3 | 未开始 | | |
| U4 | 未开始 | | |
| U5 | 未开始 | | |
| U6 | 未开始 | | |
| U7 | 未开始 | | 里程碑 M4 |

状态取值：`未开始` / `待审查` / `待人工` / `已验收`。

**设计决定记录**（§四 未规定、执行中自行取舍的地方，一条一行）
- （空）

**遗留问题**（需要 core 配合的改动等，不要在 UI 阶段自己改 core）
- （空）
