# Jellyfish Studio

> **极简深海美学的 88 键施坦威 Web 演奏台、双页乐谱架与古典练琴工作室（支持 iPad / 桌面 / 离线 PWA / Web MIDI）**
>
> *A minimalist, concert-grade 88-key Steinway web piano stage, dual-page PDF score stand, live transcription recorder, and classical practice studio — crafted for iPad Pro, desktop, and Web MIDI digital pianos.*

---

## 核心特性 · Highlights

### 1. 深海极简美学与声光联动 · Minimalist Stage
- **一笔画呼吸水母（Continuous Monoline Jellyfish）**：随演奏音高（低音深海蓝 → 中音冰银白 → 高音香槟金）与触键力度轻柔脉动。
- **国际乐谱通用符号 UI**：采用 `Ped.`、`pp—ff`、`440 / 442 Hz`、`Dry / Salon / Hall`、`gliss.`、双排 `88` / `1:1` 琴键图式等全球音乐符号，跨语言零学习成本。
- **实时滚动大谱表 + 和弦识别 + 一键导出**：实时将弹过的音符与和弦写入大谱表（80ms 和弦聚合、自动小节线），支持原样回放（`▶`）、导出标准 **SMF `.mid`**（含真实 1–127 力度与 `CC64` 延音踏板）以及纯前端排版导出 **多页 A4 高清乐谱 `.pdf`**。

### 2. 为真实钢琴手打造的触控键盘 · Pianist-First Touch Keyboard
- **严格锁长宽比无级缩放（`1:1` 模式）**：彻底解决常见触控钢琴“拉宽变面条键”的痛点，横屏最高可等比例放大至约 50% 屏高，搭配独立 88 键全景导览条（Minimap Scrubber），弹琴与切音区物理分离、零误触。
- **上下双排全 88 键模式（`88` 模式）**：上排高音 `C4–C8`（29 白键）+ 下排低音 `A0–B3`（23 白键），两排白键严格等宽、零滚动条全音域直弹；下排左侧内置大号花体 `Ped.` 延音踏板与锁定键。
- **真琴物理细节还原**：
  - **单指跨缝双键（Split-Key Press）**：还原真实钢琴大拇指/单指横按两键缝隙同时触发相邻双音的指法。
  - **杠杆 Y 轴力度 + 漆面高光反馈**：按琴键内侧轻柔（`pp`）、外沿饱满（`ff`），每颗琴键随力度在对应纵向位置浮现自然漆面镜面反光带。
  - **真琴黑键非对称偏移** + **极高音区（`F#6` 以上）无制音器自然衰减** + **多指独立 `pointerId` 追踪（弹琴绝不顶掉踏板）**。

### 3. 三层真实力度施坦威音源 · 3-Layer Steinway Audio Engine
- 支持本地热插拔 **University of Iowa 施坦威（Steinway Model B）三层实录采样（`pp / mf / ff`）**，通过等功率交叉淡变（Equal-Power Crossfade）与 RMS 精确校准实现丝滑动态过渡。
- 内置 **`A4 = 440 Hz / 442 Hz`** 古典音高切换、三档空间混响（`Dry / Salon / Hall`）与同键连击柔和叠层残响。
- 未下载采样包时自动回退至内置 Web Audio 多谐波三角琴合成引擎，开箱即响。

### 4. 全屏双页 PDF 乐谱架 · Score Theater Mode
- 点击 `Score` 自动占满琴键以外全部空间，严格保持 PDF 原始纵横比，支持 **`60%–280%` 自由缩放**（按钮 / 双指捏合 / Ctrl+滚轮）与自由滚动。
- **差异化翻页**：在 PDF 谱面上左右滑动或点击左右空白区统一翻 **2 页**；底栏 `‹` `›` 按钮精准微调翻 **1 页**；外接电钢时支持最低音 `A0` 或双击延音踏板免抬手翻页。
- 支持从 iPad **`forScore` /「文件」批量多选导入 PDF**、通过 `JELLYFISH_SCORE_DIRS` 零拷贝挂载本机乐谱目录，以及内置 **IMSLP 公版曲目检索**。

### 5. 全离线 PWA + 古典练琴生态 · Offline PWA & Practice Suite
- **纯离线可用**：联网加载一次后，演奏台、三层施坦威采样、PDF.js 离线内核、本地 MIDI/PDF 导出与 `forScore` 本地看谱均可断网运行。
- **13 首真人大师实录试听曲库 + 任意 `.mid` 自动演奏**：支持一键拉取 ASAP 公开真人钢琴家完整实录 MIDI，也可直接加载本地任意 `.mid` 文件驱动 88 键自动演奏。
- **古典练琴工具箱**：自适应弱点识谱特训、车尔尼 849 / 曲目记忆手账、乐谱同步与「🎲 古典独奏点歌台」。

---

## 快速开始 · Quick Start

### 1. 环境要求
- **Python 3.10+**（纯标准库后端，**零第三方 Python 依赖**）
- *(可选)* `ffmpeg`（仅在拉取 `pp / ff` 双层无损母带并转码 MP3 时需要）

### 2. 启动工作台
```bash
git clone https://github.com/tagataga/jellyfish-studio.git
cd jellyfish-studio

# 直接启动（默认监听本机 127.0.0.1:8765）
python server.py --host 127.0.0.1 --port 8765

# 如需同局域网 iPad / 手机访问（或配合 Tailscale Serve 反代）
python server.py --host 0.0.0.0 --port 8765
```
Windows 用户也可直接运行 `./start_studio.ps1`（加 `-Lan` 参数允许局域网访问）。

### 3. 一键拉取三层施坦威音源与真人实录 MIDI（强烈推荐）
```bash
# 1) 拉取 88 键施坦威 mf 主力实录采样（约 7.5 MB，University of Iowa EMS）
python scripts/fetch_steinway_samples.py

# 2) （可选）拉取并转码施坦威 pp / ff 双层真实力度母带（约 4.1 MB，需本机有 ffmpeg）
python scripts/fetch_steinway_dynamics.py

# 3) （可选）拉取 13 首公开真人钢琴家实录完整版示范 MIDI（约 580 KB，ASAP Dataset）
python scripts/fetch_demo_midis.py
```

### 4. 可选：挂载本机已有乐谱目录
启动前设置环境变量 `JELLYFISH_SCORE_DIRS`（多目录用分号 `;` 分隔），或在网页端「设置」中配置同步目录，即可零拷贝把本机 PDF 乐谱映射进 `Score` 谱架。

---

## iPad Pro 使用小贴士 · iPad Pro Tips

1. 在 Safari 打开服务地址后，点「分享 → **添加到主屏幕**」即可作为全屏独立 App 使用（桌面图标为黑金三角钢琴）。
2. 如双手弹奏 4–5 指以上和弦触发系统退桌面，建议在 iPad **设置 → 多任务与手势** 中关闭「四指和五指手势」，或在给老师试弹时三击电源键开启 **引导式访问（Guided Access）**。
3. 离线使用：联网打开一次待提示 `施坦威三层力度就绪` 后，即可在飞行模式下完整弹奏、录谱、导 MIDI/PDF 并打开 iPad 本地 `forScore` 乐谱。

---

## 技术架构 · Architecture

- **前端**：纯原生 ES Modules + HTML5 + CSS3 + Web Audio API + Web MIDI API + SVG 矢量五线谱 + Service Worker 离线缓存（无框架打包依赖）。
- **后端**：单文件纯 Python 标准库 `ThreadingHTTPServer` + SQLite (`server.py` / `db.py` / `repertoire_roulette.py`)。

---

## 许可证与第三方致谢 · License & Credits

本项目源代码采用 **[MIT License](./LICENSE)** 开源。

第三方开源组件与公开音频/乐谱资源致谢：
- **Steinway Model B Piano Samples**：[University of Iowa Electronic Music Studios](https://theremin.music.uiowa.edu/MISpiano.html)（公版自由使用，由 `scripts/fetch_steinway_*.py` 按需下载，未随仓库分发）。
- **Classical Performance MIDI Demos**：[ASAP Dataset (`fosfrancesco/asap-dataset`)](https://github.com/fosfrancesco/asap-dataset)（CC BY-NC-SA 4.0，仅限非商业学习与研究用途，由 `scripts/fetch_demo_midis.py` 按需下载，未随仓库分发）。
- **PDF.js**：Mozilla（Apache-2.0）。
- **qrcode-generator**：Kazuhiko Arase（MIT）。
