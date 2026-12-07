/**
 * Jellyfish Studio · 纯净演奏台（Stage Mode）+ 双页迷你谱架（Score Stand）
 * - 全球任何语言钢琴手一眼秒懂的纯音乐符号与图式 UI：
 *   * 双排 88 键 vs 单排等比大键 SVG 图式切换器 + 半屏拉伸图标
 *   * 花体 Ped. 延音踏板 + 锁图标
 *   * 实时 pp / mf / ff 三层施坦威力度层指示灯
 *   * A4 440 / 442 Hz · Dry / Salon / Hall · gliss. · 五线谱图标 · 双页谱架图标 · 全屏图标
 * - 上半屏一键切换：一笔画呼吸水母 + 实时发光大谱表 <-> 双页并排 PDF 乐谱架（支持谱库直选 + 本地/iPad 现场选 PDF + 点击/踏板翻页）
 */

import { midiToNoteName } from "./audio-engine.js";
import { renderStaffSvg } from "./staff-svg.js";
import { exportMidiFile, exportScorePdfFile } from "./export-utils.js";
import { DEMO_PERFORMANCES, parseMidiArrayBuffer } from "./demo-repertoire.js";

const BASE_PATH = window.location.pathname.startsWith("/piano") ? "/piano" : "";
const withBase = (p) => `${BASE_PATH}${p.startsWith("/") ? p : "/" + p}`;

const PC_NAMES_FLAT = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const PC_STAFF_SPEC = [
  { letter: "C", acc: "" },
  { letter: "D", acc: "b" },
  { letter: "D", acc: "" },
  { letter: "E", acc: "b" },
  { letter: "E", acc: "" },
  { letter: "F", acc: "" },
  { letter: "F", acc: "#" },
  { letter: "G", acc: "" },
  { letter: "A", acc: "b" },
  { letter: "A", acc: "" },
  { letter: "B", acc: "b" },
  { letter: "B", acc: "" },
];

const CHORD_PATTERNS = [
  { name: "", intervals: [0, 4, 7] },
  { name: "m", intervals: [0, 3, 7] },
  { name: "dim", intervals: [0, 3, 6] },
  { name: "aug", intervals: [0, 4, 8] },
  { name: "sus4", intervals: [0, 5, 7] },
  { name: "sus2", intervals: [0, 2, 7] },
  { name: "maj7", intervals: [0, 4, 7, 11] },
  { name: "7", intervals: [0, 4, 7, 10] },
  { name: "m7", intervals: [0, 3, 7, 10] },
  { name: "m(maj7)", intervals: [0, 3, 7, 11] },
  { name: "m7♭5", intervals: [0, 3, 6, 10] },
  { name: "dim7", intervals: [0, 3, 6, 9] },
  { name: "6", intervals: [0, 4, 7, 9] },
  { name: "m6", intervals: [0, 3, 7, 9] },
  { name: "add9", intervals: [0, 2, 4, 7] },
  { name: "m(add9)", intervals: [0, 2, 3, 7] },
  { name: "maj9", intervals: [0, 2, 4, 7, 11] },
  { name: "9", intervals: [0, 2, 4, 7, 10] },
  { name: "m9", intervals: [0, 2, 3, 7, 10] },
  { name: "7sus4", intervals: [0, 5, 7, 10] },
];

function detectChordName(sortedMidis) {
  if (!sortedMidis || sortedMidis.length === 0) return "";
  if (sortedMidis.length === 1) {
    return midiToNoteName(sortedMidis[0]).replace("#", "♯").replace("b", "♭");
  }
  const bassPc = sortedMidis[0] % 12;
  const pcs = Array.from(new Set(sortedMidis.map((m) => m % 12)));
  if (pcs.length === 1) return `${PC_NAMES_FLAT[pcs[0]]} (8va)`;
  if (pcs.length === 2) {
    const diff = (pcs[1] - pcs[0] + 12) % 12;
    const ivs = { 1: "m2", 2: "M2", 3: "m3", 4: "M3", 5: "P4", 6: "TT", 7: "P5", 8: "m6", 9: "M6", 10: "m7", 11: "M7" };
    return `${PC_NAMES_FLAT[bassPc]} · ${ivs[diff] || ""}`;
  }
  let best = null;
  for (const root of pcs) {
    const relSet = new Set(pcs.map((p) => (p - root + 12) % 12));
    for (const pat of CHORD_PATTERNS) {
      if (pat.intervals.length !== relSet.size) continue;
      if (pat.intervals.every((iv) => relSet.has(iv))) {
        const isRootBass = root === bassPc;
        const score = pat.intervals.length * 10 + (isRootBass ? 5 : 0);
        if (!best || score > best.score) {
          const slash = isRootBass ? "" : ` / ${PC_NAMES_FLAT[bassPc]}`;
          best = { label: `${PC_NAMES_FLAT[root]}${pat.name}${slash}`, score };
        }
      }
    }
  }
  if (best) return best.label;
  return pcs.slice(0, 5).map((p) => PC_NAMES_FLAT[p]).join(" · ");
}

export function buildOneLineJellyfishSvg(idPrefix = "jf") {
  return `
    <svg class="jf-svg" viewBox="0 0 360 400" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${idPrefix}-stroke" x1="60" y1="40" x2="300" y2="360" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="var(--jf-glow-a, #8cd4ff)" stop-opacity="0.92" />
          <stop offset="52%" stop-color="var(--jf-glow-b, #e8f1ff)" stop-opacity="0.72" />
          <stop offset="100%" stop-color="var(--jf-glow-c, #d9b06a)" stop-opacity="0.45" />
        </linearGradient>
        <filter id="${idPrefix}-softglow" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="4.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <circle class="jf-ripple jf-ripple--1" cx="180" cy="138" r="56" />
      <circle class="jf-ripple jf-ripple--2" cx="180" cy="138" r="88" />
      <path
        class="jf-monoline"
        filter="url(#${idPrefix}-softglow)"
        stroke="url(#${idPrefix}-stroke)"
        stroke-width="2.1"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M 118 352
           C 104 310, 128 274, 114 236
           C 104 208, 86 192, 92 170
           C 96 154, 110 156, 102 138
           C 94 114, 124 58, 182 56
           C 242 54, 272 110, 260 144
           C 252 164, 232 168, 214 162
           C 194 156, 174 174, 152 164
           C 132 155, 114 166, 112 146
           C 110 120, 140 84, 182 84
           C 218 84, 238 112, 232 138
           C 226 164, 188 164, 174 196
           C 160 228, 182 264, 166 306
           C 156 332, 166 356, 174 374
           C 182 346, 198 318, 196 280
           C 194 242, 208 214, 224 188
           C 238 166, 250 184, 242 214
           C 234 244, 254 276, 238 320
           C 230 342, 236 358, 244 368"
      />
    </svg>
  `;
}

// 全球钢琴手一眼看懂的纯图标（双排 88 键 vs 单排等比放大）
export const ICON_DUAL_88 = `
  <svg viewBox="0 0 24 16" width="20" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <rect x="1" y="1" width="22" height="6" rx="1"/>
    <path d="M4.5 1v3.6M7.5 1v3.6M11.5 1v3.6M14.5 1v3.6M17.5 1v3.6M20 1v3.6" stroke-width="1.4"/>
    <rect x="1" y="9" width="22" height="6" rx="1"/>
    <path d="M4.5 9v3.6M7.5 9v3.6M11.5 9v3.6M14.5 9v3.6M17.5 9v3.6M20 9v3.6" stroke-width="1.4"/>
  </svg>
`;

export const ICON_ZOOM_1TO1 = `
  <svg viewBox="0 0 24 16" width="20" height="14" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <rect x="1" y="1.5" width="22" height="13" rx="1.4"/>
    <path d="M8.3 1.5v13M15.7 1.5v13"/>
    <rect x="6.4" y="1.5" width="3.8" height="8" rx="0.7" fill="currentColor"/>
    <rect x="13.8" y="1.5" width="3.8" height="8" rx="0.7" fill="currentColor"/>
  </svg>
`;

export class StageModule {
  constructor({ rootEl, midiBridge, audioEngine, keyboardView, notify, onScoresUpdated }) {
    this.root = rootEl;
    this.midi = midiBridge;
    this.audio = audioEngine;
    this.keyboard = keyboardView;
    this.notify = notify;
    this.onScoresUpdated = onScoresUpdated || null;

    this.scores = [];
    this.mountedScores = [];
    this.localSessionScores = []; // 离线/现场从 iPad 文件或 forScore 打开的本地 PDF 清单
    this.heldMidis = new Set();
    this.sustainedMidis = new Set();
    this.sustainLocked = false;
    this.sustainMomentary = false;
    this._sustainPointerId = null;
    this.showStaff = true;
    this.scoreMode = false;
    // 手机竖屏窄屏默认单页 1P 保证清晰可读，横屏/平板默认双页并排 2P
    this.scoreSpread = window.innerWidth < 720 ? 1 : 2;
    this.pureFullscreen = false;

    // 迷你谱架 PDF.js 状态（严格原比例，自由缩放 + 滚动）
    this.pdfDoc = null;
    this.pdfPage = 1;
    this.pdfTotal = 0;
    this.pdfTitle = "";
    this.pdfZoom = 1.0; // 1.0 = 精准原比例适配当前视口，支持 0.6..2.8 自由缩放
    this._pdfRenderGen = 0;
    this._pdfRenderTasks = [];
    this._pdfResizeTimer = null;
    this._scoreBarCollapsed = false;
    this.gestureLockEnabled = true;
    this._localObjectUrl = null;
    this._lastPedalTapAt = 0;

    // 实时演奏记录流（支持大谱表滚动显示 + 施坦威原样回放 + MIDI / PDF 导出）
    this.rawMidiLog = [];      // { t, type, midi?, velocity?, down? }
    this.phraseHistory = [];   // { t, notes: [...] }
    this._isReplaying = false;
    this._replayTimers = [];

    this._pulseTimer = null;
    this._clearStaffTimer = null;
    this._dynTimer = null;

    if (window.pdfjsLib && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = withBase("/vendor/pdfjs/pdf.worker.min.js");
    }

    this.render();
    this._bindEvents();
    this._bindMidi();
    this.syncKeyboardModeUi(this.keyboard.viewMode);
  }

  setScores(scores, mountedScores = null) {
    if (Array.isArray(scores)) this.scores = scores;
    if (Array.isArray(mountedScores)) this.mountedScores = mountedScores;
    this._rebuildScoreSelect();
  }

  _rebuildScoreSelect() {
    const sel = this.root.querySelector("#stage-score-select");
    if (!sel) return;
    const prev = sel.value;
    const total = this.scores.length + this.mountedScores.length + this.localSessionScores.length;
    const parts = [`<option value="">— 乐谱 (${total}) —</option>`];

    if (this.scores.length > 0) {
      parts.push(
        `<optgroup label="Jellyfish 曲库 / forScore 导入">` +
          this.scores
            .map((s) => `<option value="db:${s.id}">${s.title}${s.composer ? " · " + s.composer : ""}</option>`)
            .join("") +
          `</optgroup>`
      );
    }
    if (this.mountedScores.length > 0) {
      parts.push(
        `<optgroup label="本机挂载目录">` +
          this.mountedScores
            .map((m) => `<option value="mount:${m.token}">${m.title}${m.composer ? " · " + m.composer : ""}</option>`)
            .join("") +
          `</optgroup>`
      );
    }
    if (this.localSessionScores.length > 0) {
      parts.push(
        `<optgroup label="当前本地打开（离线可用）">` +
          this.localSessionScores
            .map((l) => `<option value="local:${l.id}">${l.title}</option>`)
            .join("") +
          `</optgroup>`
      );
    }

    sel.innerHTML = parts.join("");
    if (prev && sel.querySelector(`option[value="${prev}"]`)) {
      sel.value = prev;
    }
  }

  syncKeyboardModeUi(mode) {
    this.root.querySelectorAll("[data-kb-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.kbMode === mode);
    });
    const anchors = this.root.querySelector("#stage-octave-anchors");
    if (anchors) anchors.hidden = mode === "dual88";
    const sustainWrap = this.root.querySelector("#stage-sustain-wrap");
    // 双排 88 键模式左侧已自带大号 Ped. 踏板，自动收起重复的悬浮踏板让谱架视野更大
    if (sustainWrap) sustainWrap.hidden = mode === "dual88";
    if (this.scoreMode && this.pdfDoc) {
      window.setTimeout(() => this._renderPdfPages(), 100);
    }
  }

  syncSustainFromKeyboard({ down, locked }) {
    this.sustainLocked = Boolean(locked);
    this.midi.triggerPedal(Boolean(down), "touch");
    const btn = this.root.querySelector("#stage-sustain-btn");
    const lockBtn = this.root.querySelector("#stage-sustain-lock");
    btn?.classList.toggle("is-down", Boolean(down));
    lockBtn?.classList.toggle("is-active", this.sustainLocked);
    if (!down) {
      this.sustainedMidis.clear();
      this._refreshHarmonyDisplay();
    }
  }

  render() {
    this.root.innerHTML = `
      <div class="stage-canvas" id="stage-canvas">
        <!-- 顶栏极简 HUD：实时和弦 + 三层力度指示灯 + 全球通用乐谱符号按钮 -->
        <div class="stage-top-hud">
          <div class="stage-chord-zone">
            <div class="stage-chord-row">
              <div class="stage-chord-name tabular" id="stage-chord-name">Jellyfish</div>
              <div class="dyn-meter" id="stage-dyn-meter" title="Steinway 3-Layer Dynamics (pp / mf / ff)">
                <span data-dyn="pp">pp</span>
                <span data-dyn="mf">mf</span>
                <span data-dyn="ff">ff</span>
              </div>
            </div>
            <div class="stage-notes-strip tabular" id="stage-notes-strip">Steinway 88 · pp / mf / ff</div>
          </div>

          <div class="stage-quick-pills">
            <!-- 试听曲库 / 自动演奏（10 首古典与印象派精选 + 本地 MIDI 播放） -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-jukebox-btn" title="Demo Repertoire & MIDI Player / 试听曲库与本地 MIDI 演奏">
              <span aria-hidden="true">♫</span>
              <span id="stage-jukebox-label">Demo</span>
            </button>

            <!-- 乐谱架开关（翻开的双页谱架图标） -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-score-toggle" title="Score Stand / 上半屏双页乐谱">
              <svg viewBox="0 0 20 16" width="16" height="14" fill="none" stroke="currentColor" stroke-width="1.4">
                <path d="M2 2.5C5 1.8 8 2.2 10 3.6c2-1.4 5-1.8 8-1.1v10.8c-3-.7-6-.3-8 1.1-2-1.4-5-1.8-8-1.1V2.5Z"/>
                <path d="M10 3.6v10.8"/>
              </svg>
              <span>Score</span>
            </button>

            <!-- 实时大谱表开关（五线谱图标） -->
            <button type="button" class="jf-pill jf-pill--icon is-active" id="stage-toggle-staff" title="Live Grand Staff / 实时大谱表">
              <svg viewBox="0 0 20 14" width="16" height="12" fill="none" stroke="currentColor" stroke-width="1.15">
                <path d="M1 2.5h18M1 5.5h18M1 8.5h18M1 11.5h18"/>
                <ellipse cx="10" cy="7" rx="2.4" ry="1.7" fill="currentColor"/>
              </svg>
            </button>

            <!-- 国际音高标准 440 / 442 Hz -->
            <button type="button" class="jf-pill tabular" id="stage-tuning-btn" title="Concert Pitch A4 = 440 / 442 Hz">440 Hz</button>

            <!-- 声场（Dry / Salon / Hall） -->
            <button type="button" class="jf-pill is-active" id="stage-space-btn" title="Acoustic Space (Dry / Salon / Hall)">Salon</button>

            <!-- 动态力度符号（pp—ff vs mf） -->
            <button type="button" class="jf-pill jf-pill--serif is-active" id="stage-lever-btn" title="Touch Velocity Curve (pp–ff Dynamic / mf Fixed)">pp—ff</button>

            <!-- 滑奏符号（gliss.） -->
            <button type="button" class="jf-pill jf-pill--serif is-active" id="stage-gliss-btn" title="Glissando Slide">gliss.</button>

            <!-- 单指跨缝双键（拇指同时压两键） -->
            <button type="button" class="jf-pill jf-pill--icon is-active" id="stage-splitkey-btn" title="Split-Key Press / 单指按在键缝同时触发两键">
              <svg viewBox="0 0 18 14" width="15" height="12" fill="none" stroke="currentColor" stroke-width="1.3">
                <rect x="1.5" y="1.5" width="7.5" height="11" rx="1"/>
                <rect x="9" y="1.5" width="7.5" height="11" rx="1"/>
                <circle cx="9" cy="8.5" r="2.6" fill="currentColor"/>
              </svg>
              <span class="tabular">2</span>
            </button>

            <!-- App 内一键防误触手势锁（关闭/开启多指手势拦截） -->
            <button type="button" class="jf-pill jf-pill--icon is-active" id="stage-gesture-lock" title="Touch Gesture Lock / 开启或关闭 iOS 防误触手势拦截">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45">
                <rect x="3.5" y="7.2" width="9" height="6.8" rx="1.8"/>
                <path d="M5.5 7.2V5.1a2.5 2.5 0 0 1 5 0v2.1"/>
              </svg>
              <span>Touch</span>
            </button>

            <!-- 纯享全屏图标 -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-pure-btn" title="Zen Fullscreen / 纯享全屏">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45">
                <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/>
              </svg>
            </button>
          </div>
        </div>

        <!-- 中央主区 A：一笔画水母 + 实时滚动大谱表（含回放 / MIDI / PDF 导出） -->
        <div class="stage-center" id="stage-art-center">
          <div class="stage-jellyfish-wrap" id="stage-jellyfish-wrap">
            ${buildOneLineJellyfishSvg("stage-jf")}
          </div>
          <div class="stage-staff-glass" id="stage-staff-glass">
            <div class="stage-staff-mount" id="stage-staff-mount"></div>
            <div class="staff-capture-bar">
              <span class="capture-count tabular" id="stage-capture-count">0 notes</span>
              <div class="capture-actions">
                <button type="button" class="jf-mini-btn" id="stage-replay-btn" title="Replay / 回放刚才的演奏" disabled>▶</button>
                <button type="button" class="jf-mini-btn tabular" id="stage-export-midi" title="Export Standard MIDI (.mid)" disabled>MID</button>
                <button type="button" class="jf-mini-btn tabular" id="stage-export-pdf" title="Export Score PDF (.pdf)" disabled>PDF</button>
                <button type="button" class="jf-mini-btn" id="stage-clear-history" title="Clear / 清空记录" disabled>✕</button>
              </div>
            </div>
          </div>
        </div>

        <!-- 中央主区 B：全屏剧场式双页 PDF 乐谱架（工具条下置紧贴琴键上方，彻底避开 iPadOS 顶边系统按钮） -->
        <div class="stage-score-stand" id="stage-score-stand" hidden>
          <div class="score-stand-pages" id="stage-score-pages">
            <div class="score-empty-hint" id="stage-score-empty">
              <p>选择下方谱库 / 硬盘挂载乐谱，或点 <strong>+ PDF</strong> 从 iPad <strong>forScore</strong> 批量导入</p>
              <p class="muted-note">严格原比例自由缩放 · 左右滑动或点击两侧空白翻 2 页 · 下方 ‹ › 微调翻 1 页</p>
            </div>
            <div class="score-canvas-pair" id="stage-score-canvas-pair" hidden>
              <div class="score-page-slot" id="stage-page-slot-1">
                <canvas id="stage-pdf-canvas-1"></canvas>
              </div>
              <div class="score-page-slot" id="stage-page-slot-2">
                <canvas id="stage-pdf-canvas-2"></canvas>
              </div>
            </div>
          </div>

          <button type="button" class="score-bar-restore" id="stage-score-bar-restore" hidden title="展开乐谱工具栏">
            <span>Score ▴</span>
          </button>

          <div class="score-stand-bar" id="stage-score-bar">
            <div class="score-stand-left">
              <select id="stage-score-select" class="field-input field-input--xs score-select"></select>
              <button type="button" class="jf-chip" id="stage-score-local-btn" title="从 iPad 文件 / forScore 批量选 PDF（离线可看，在线自动入库）">+ PDF</button>
              <button type="button" class="jf-chip" id="stage-imslp-open-btn" title="IMSLP 搜谱直达">IMSLP</button>
              <input type="file" id="stage-score-file-input" accept="application/pdf,.pdf" multiple hidden />
            </div>

            <div class="score-stand-mid">
              <button type="button" class="jf-chip" id="stage-pdf-prev" title="上一页（翻 1 页）" aria-label="Previous 1 page">‹</button>
              <span class="score-page-readout tabular" id="stage-pdf-page-readout">—</span>
              <button type="button" class="jf-chip" id="stage-pdf-next" title="下一页（翻 1 页）" aria-label="Next 1 page">›</button>

              <div class="score-zoom-cluster" title="PDF Zoom / 自由缩放乐谱（不拉伸）">
                <button type="button" class="jf-chip" id="stage-pdf-zoom-out" aria-label="Zoom out">−</button>
                <button type="button" class="jf-chip tabular" id="stage-pdf-zoom-reset" title="Reset Fit">100%</button>
                <button type="button" class="jf-chip" id="stage-pdf-zoom-in" aria-label="Zoom in">+</button>
              </div>
            </div>

            <div class="score-stand-right">
              <div class="mode-seg mode-seg--xs" role="group" aria-label="Page spread">
                <button type="button" class="mode-seg__btn" data-spread="1" title="Single Page">1P</button>
                <button type="button" class="mode-seg__btn is-active" data-spread="2" title="Two Pages Side-by-Side">2P</button>
              </div>
              <div class="mode-seg mode-seg--xs" role="group" aria-label="Keyboard layout">
                <button type="button" class="mode-seg__btn" data-kb-mode="dual88" title="Dual 88">88</button>
                <button type="button" class="mode-seg__btn is-active" data-kb-mode="zoom" title="1:1 Zoom">1:1</button>
              </div>
              <button type="button" class="jf-chip" id="stage-score-bar-collapse" title="收起工具栏让谱面 100% 无遮挡">▾</button>
              <button type="button" class="jf-chip" id="stage-score-close" title="退出乐谱模式">✕</button>
            </div>
          </div>

          <!-- IMSLP 极速搜谱浮窗 -->
          <dialog class="studio-dialog imslp-dialog" id="stage-imslp-dialog">
            <div class="dialog-form">
              <div class="dialog-head">
                <h3>IMSLP 公版乐谱检索</h3>
                <button type="button" class="icon-close" id="stage-imslp-close" aria-label="关闭">×</button>
              </div>
              <form id="stage-imslp-form" class="imslp-search-row">
                <input type="search" id="stage-imslp-input" class="field-input" placeholder="输入中/英/日文，如 拉威尔 水之嬉戏 / Chopin Ballade" />
                <button type="submit" class="btn btn-primary btn-sm">搜索</button>
              </form>
              <div class="imslp-results" id="stage-imslp-results">
                <p class="muted-note">从 IMSLP 下载 PDF 后，点上方 <strong>+ PDF</strong> 即可当场双页看谱并自动同步入库。</p>
              </div>
            </div>
          </dialog>
        </div>

        <!-- 音乐会级试听曲库 & 本地 MIDI 自动演奏浮窗 -->
        <dialog class="studio-dialog jukebox-dialog" id="stage-jukebox-dialog">
          <div class="dialog-form">
            <div class="dialog-head">
              <h3>♫ 施坦威试听曲库（离线可用）</h3>
              <div class="jukebox-head-actions">
                <button type="button" class="btn btn-subtle btn-xs" id="stage-midi-load-btn" title="打开本地任意 .mid 标准 MIDI 文件自动演奏">+ MIDI</button>
                <input type="file" id="stage-midi-file-input" accept=".mid,.midi,audio/midi" hidden />
                <button type="button" class="icon-close" id="stage-jukebox-close" aria-label="关闭">×</button>
              </div>
            </div>
            <div class="jukebox-list" id="stage-jukebox-list"></div>
          </div>
        </dialog>

        <!-- 底部 HUD：花体 Ped. 踏板 + 全球通用 88 / 1:1 键盘模式图式切换器 -->
        <div class="stage-bottom-hud">
          <div class="sustain-cluster" id="stage-sustain-wrap">
            <button type="button" class="sustain-pedal-btn" id="stage-sustain-btn" aria-label="Sustain Pedal">
              <span class="sustain-dot"></span>
              <span class="ped-glyph">Ped.</span>
            </button>
            <button type="button" class="sustain-lock-btn" id="stage-sustain-lock" title="Hold Ped.">
              <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5">
                <rect x="3.5" y="7.2" width="9" height="6.8" rx="1.8"/>
                <path d="M5.5 7.2V5.1a2.5 2.5 0 0 1 5 0v2.1"/>
              </svg>
            </button>
          </div>

          <div class="stage-right-hud">
            <div class="stage-anchor-cluster" id="stage-octave-anchors">
              <button type="button" class="jf-chip tabular" data-anchor-midi="48">C3</button>
              <button type="button" class="jf-chip is-accent tabular" data-anchor-midi="60">C4</button>
              <button type="button" class="jf-chip tabular" data-anchor-midi="72">C5</button>
            </div>

            <!-- 全球钢琴手零语言门槛切换器：双排 88 键 vs 单排 1:1 等比例缩放 + 半屏快捷 -->
            <div class="mode-seg" role="group" aria-label="Keyboard layout mode">
              <button type="button" class="mode-seg__btn" data-kb-mode="dual88" title="Dual-Tier Full 88 Keys / 双排全 88 键">
                ${ICON_DUAL_88}
                <span class="tabular">88</span>
              </button>
              <button type="button" class="mode-seg__btn is-active" data-kb-mode="zoom" title="Proportional Zoom Keyboard / 等比例大键">
                ${ICON_ZOOM_1TO1}
                <span class="tabular">1:1</span>
              </button>
            </div>

            <button type="button" class="jf-chip jf-chip--icon" id="stage-halfscreen-btn" title="50% Height / 半屏大键">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3"/>
              </svg>
              <span class="tabular">½</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this._renderLiveStaff([]);
    this.root.querySelectorAll("[data-spread]").forEach((x) =>
      x.classList.toggle("is-active", Number(x.dataset.spread) === this.scoreSpread)
    );
  }

  _bindEvents() {
    // 试听曲库浮窗（10 首古典与印象派名曲 + 本地 .mid 标准 MIDI 自动演奏）
    const jukeDlg = this.root.querySelector("#stage-jukebox-dialog");
    const jukeList = this.root.querySelector("#stage-jukebox-list");
    const jukeBtn = this.root.querySelector("#stage-jukebox-btn");
    const jukeLabel = this.root.querySelector("#stage-jukebox-label");

    const renderJukebox = () => {
      const playingKey = this.midi.demoPlayingKey;
      jukeList.innerHTML = Object.entries(DEMO_PERFORMANCES)
        .map(([key, item]) => {
          const active = playingKey === key;
          return `
            <button type="button" class="jukebox-item ${active ? "is-playing" : ""}" data-demo-key="${key}">
              <div class="jukebox-item__main">
                <strong>${item.name}</strong>
                <span>${item.composer || ""} · ${item.era || ""}</span>
              </div>
              <span class="jukebox-item__badge">${active ? "■ 停止" : "▶ 试听"}</span>
            </button>
          `;
        })
        .join("");
      jukeList.querySelectorAll("[data-demo-key]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = btn.dataset.demoKey;
          this.audio.unlock();
          if (this.midi.demoPlayingKey === k) {
            this.midi.stopDemo();
          } else {
            this.midi.playDemo(k);
            jukeDlg.close();
          }
          renderJukebox();
        });
      });
    };

    jukeBtn.addEventListener("click", () => {
      renderJukebox();
      jukeDlg.showModal();
    });
    this.root.querySelector("#stage-jukebox-close").addEventListener("click", () => jukeDlg.close());

    const midiLoadBtn = this.root.querySelector("#stage-midi-load-btn");
    const midiFileInput = this.root.querySelector("#stage-midi-file-input");
    midiLoadBtn.addEventListener("click", () => midiFileInput.click());
    midiFileInput.addEventListener("change", async () => {
      const f = midiFileInput.files?.[0];
      midiFileInput.value = "";
      if (!f) return;
      try {
        this.audio.unlock();
        const buf = await f.arrayBuffer();
        const parsed = parseMidiArrayBuffer(buf);
        jukeDlg.close();
        this.midi.playParsedMidi(parsed, f.name.replace(/\.midi?$/i, ""));
      } catch (err) {
        this.notify?.(`MIDI 解析失败：${err.message}`, "error");
      }
    });

    this.midi.on("demoState", ({ playing }) => {
      jukeBtn.classList.toggle("is-active", playing);
      if (jukeLabel) jukeLabel.textContent = playing ? "Playing" : "Demo";
      if (jukeDlg.open) renderJukebox();
    });

    const staffToggle = this.root.querySelector("#stage-toggle-staff");
    const staffGlass = this.root.querySelector("#stage-staff-glass");
    staffToggle.addEventListener("click", () => {
      if (this.scoreMode) this._setScoreMode(false);
      this.showStaff = !this.showStaff;
      staffToggle.classList.toggle("is-active", this.showStaff);
      staffGlass.classList.toggle("is-hidden", !this.showStaff);
    });

    // 迷你双页乐谱架开关
    const scoreToggle = this.root.querySelector("#stage-score-toggle");
    scoreToggle.addEventListener("click", () => this._setScoreMode(!this.scoreMode));
    this.root.querySelector("#stage-score-close").addEventListener("click", () => this._setScoreMode(false));

    // 选择谱库 / 电脑硬盘挂载 / 离线本地 PDF
    const scoreSel = this.root.querySelector("#stage-score-select");
    scoreSel.addEventListener("change", () => {
      const val = String(scoreSel.value || "");
      if (val.startsWith("db:")) {
        const id = Number(val.slice(3));
        const found = this.scores.find((s) => s.id === id);
        if (found) this._openPdfSource(withBase(`/api/scores/${found.id}/file`), found.title);
      } else if (val.startsWith("mount:")) {
        const token = val.slice(6);
        const found = this.mountedScores.find((m) => m.token === token);
        if (found) this._openPdfSource(withBase(`/api/mounted-scores/${found.token}/file`), found.title);
      } else if (val.startsWith("local:")) {
        const lid = val.slice(6);
        const found = this.localSessionScores.find((l) => l.id === lid);
        if (found) this._openPdfSource(found.blobUrl, found.title);
      }
    });

    // 从 iPad 文件 / forScore 批量多选 PDF（立刻本地秒开，在线时静默同步入库）
    const localBtn = this.root.querySelector("#stage-score-local-btn");
    const fileInput = this.root.querySelector("#stage-score-file-input");
    localBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const files = Array.from(fileInput.files || []).filter((f) =>
        f.name.toLowerCase().endsWith(".pdf") || f.type === "application/pdf"
      );
      fileInput.value = "";
      if (files.length === 0) return;

      // 第一本立刻通过本地 Blob 秒开（离线模式也能 100% 流畅看 forScore 乐谱！）
      const addedLocal = [];
      for (const f of files) {
        const blobUrl = URL.createObjectURL(f);
        const lid = `loc-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
        const cleanTitle = f.name.replace(/\.pdf$/i, "").replace(/^IMSLP\d+[-_]?(?:PMLP\d+[-_]?)?/i, "").replace(/[_=]+/g, " ").trim();
        const item = { id: lid, title: cleanTitle || f.name, blobUrl, file: f };
        this.localSessionScores.unshift(item);
        addedLocal.push(item);
      }
      this._rebuildScoreSelect();
      const firstLocal = addedLocal[0];
      if (scoreSel) scoreSel.value = `local:${firstLocal.id}`;
      await this._openPdfSource(firstLocal.blobUrl, firstLocal.title);

      // 若在线，静默将选中的 PDF 批量同步进家里电脑的 Jellyfish 曲库（保留多端同步）
      if (navigator.onLine) {
        this._syncLocalFilesToServer(files);
      } else {
        this.notify?.(`离线模式：已载入 ${files.length} 本本地 PDF`);
      }
    });

    // IMSLP 极速搜谱浮窗
    const imslpDlg = this.root.querySelector("#stage-imslp-dialog");
    const imslpInput = this.root.querySelector("#stage-imslp-input");
    const imslpResults = this.root.querySelector("#stage-imslp-results");
    this.root.querySelector("#stage-imslp-open-btn").addEventListener("click", () => {
      imslpDlg.showModal();
      window.setTimeout(() => imslpInput.focus(), 60);
    });
    this.root.querySelector("#stage-imslp-close").addEventListener("click", () => imslpDlg.close());
    this.root.querySelector("#stage-imslp-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = imslpInput.value.trim();
      if (!q) return;
      imslpResults.innerHTML = `<p class="muted-note">正在检索 IMSLP 公版目录...</p>`;
      try {
        const res = await fetch(withBase(`/api/imslp/search?q=${encodeURIComponent(q)}`), { credentials: "include" });
        const data = await res.json();
        const items = data.items || [];
        const fallbackUrl = data.search_url || `https://imslp.org/index.php?title=Special:Search&search=${encodeURIComponent(q)}`;
        if (items.length === 0) {
          imslpResults.innerHTML = `
            <p class="muted-note">未在快捷目录中直接命中「${q}」。</p>
            <a class="btn btn-primary btn-sm" href="${fallbackUrl}" target="_blank" rel="noopener">前往 IMSLP 官方搜索页 ↗</a>
          `;
          return;
        }
        imslpResults.innerHTML =
          `<div class="imslp-list">` +
          items
            .map(
              (it) =>
                `<a class="imslp-item" href="${it.url}" target="_blank" rel="noopener"><span>${it.title}</span><span class="imslp-arrow">IMSLP ↗</span></a>`
            )
            .join("") +
          `</div>` +
          `<div class="imslp-foot"><a class="link-btn" href="${fallbackUrl}" target="_blank" rel="noopener">查看更多 IMSLP 检索结果 ↗</a></div>`;
      } catch {
        const directUrl = `https://imslp.org/index.php?title=Special:Search&search=${encodeURIComponent(q)}`;
        imslpResults.innerHTML = `
          <p class="muted-note">当前未连上电脑服务，可直接跳转 IMSLP 官网检索：</p>
          <a class="btn btn-primary btn-sm" href="${directUrl}" target="_blank" rel="noopener">打开 IMSLP 搜索「${q}」↗</a>
        `;
      }
    });

    // 单页/双页切换与翻页
    this.root.querySelectorAll("[data-spread]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.scoreSpread = Number(btn.dataset.spread) === 1 ? 1 : 2;
        this.root.querySelectorAll("[data-spread]").forEach((x) =>
          x.classList.toggle("is-active", Number(x.dataset.spread) === this.scoreSpread)
        );
        this._renderPdfPages();
      });
    });

    // 顶栏 ‹ › 按键精准翻 1 页（方便对齐封面页或单页微调）；PDF 谱面左右滑动翻 2 页
    this.root.querySelector("#stage-pdf-prev").addEventListener("click", () => this._turnPageBy(-1));
    this.root.querySelector("#stage-pdf-next").addEventListener("click", () => this._turnPageBy(1));

    // PDF 自由缩放控制（− / 100% 重置 / + + 滚轮缩放 + iPad 双指捏合缩放 + 单指左右滑翻 2 页）
    const applyPdfZoom = (nextZoom) => {
      this.pdfZoom = Math.max(0.6, Math.min(2.8, Math.round(nextZoom * 20) / 20));
      const resetBtn = this.root.querySelector("#stage-pdf-zoom-reset");
      if (resetBtn) resetBtn.textContent = `${Math.round(this.pdfZoom * 100)}%`;
      this._renderPdfPages();
    };
    this.root.querySelector("#stage-pdf-zoom-out").addEventListener("click", () => applyPdfZoom(this.pdfZoom - 0.2));
    this.root.querySelector("#stage-pdf-zoom-in").addEventListener("click", () => applyPdfZoom(this.pdfZoom + 0.2));
    this.root.querySelector("#stage-pdf-zoom-reset").addEventListener("click", () => applyPdfZoom(1.0));

    const pagesViewport = this.root.querySelector("#stage-score-pages");
    pagesViewport.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        applyPdfZoom(this.pdfZoom + (e.deltaY < 0 ? 0.15 : -0.15));
      },
      { passive: false }
    );

    // 触控手势：双指捏合自由缩放 + 单指左右滑动翻 2 页 + 点击 PDF 左右空白翻 2 页
    let pinchStartDist = 0;
    let pinchStartZoom = 1.0;
    let swipeStart = null;
    let lastGestureAt = 0;

    pagesViewport.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 2) {
          swipeStart = null;
          pinchStartDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          pinchStartZoom = this.pdfZoom;
        } else if (e.touches.length === 1 && this.pdfDoc) {
          const t = e.touches[0];
          const maxScrollX = Math.max(0, pagesViewport.scrollWidth - pagesViewport.clientWidth);
          swipeStart = {
            x: t.clientX,
            y: t.clientY,
            t: performance.now(),
            atLeftEdge: pagesViewport.scrollLeft <= 4,
            atRightEdge: maxScrollX <= 4 || pagesViewport.scrollLeft >= maxScrollX - 4,
          };
        }
      },
      { passive: true }
    );
    pagesViewport.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2 && pinchStartDist > 10) {
          swipeStart = null;
          e.preventDefault();
          const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          const ratio = dist / pinchStartDist;
          this.pdfZoom = Math.max(0.6, Math.min(2.8, pinchStartZoom * ratio));
          const resetBtn = this.root.querySelector("#stage-pdf-zoom-reset");
          if (resetBtn) resetBtn.textContent = `${Math.round(this.pdfZoom * 100)}%`;
        }
      },
      { passive: false }
    );
    pagesViewport.addEventListener("touchend", (e) => {
      if (pinchStartDist > 0) {
        pinchStartDist = 0;
        swipeStart = null;
        lastGestureAt = performance.now();
        this._renderPdfPages();
        return;
      }
      if (swipeStart && e.changedTouches.length === 1 && this.pdfDoc) {
        const t = e.changedTouches[0];
        const dx = t.clientX - swipeStart.x;
        const dy = t.clientY - swipeStart.y;
        const dt = performance.now() - swipeStart.t;
        const isHorizontal = Math.abs(dx) >= 58 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 700;
        if (isHorizontal) {
          if (dx < 0 && (this.pdfZoom <= 1.05 || swipeStart.atRightEdge)) {
            lastGestureAt = performance.now();
            this._turnPageBy(2);
          } else if (dx > 0 && (this.pdfZoom <= 1.05 || swipeStart.atLeftEdge)) {
            lastGestureAt = performance.now();
            this._turnPageBy(-2);
          }
        }
        swipeStart = null;
      }
    });

    // 点击 PDF 页面之外的左右空白区：与左右滑动一致翻 2 页
    pagesViewport.addEventListener("click", (e) => {
      if (!this.pdfDoc) return;
      if (performance.now() - lastGestureAt < 320) return;
      if (e.target.closest?.("canvas, button, select, input")) return;
      const rect = pagesViewport.getBoundingClientRect();
      if (!rect.width) return;
      const isRightHalf = e.clientX >= rect.left + rect.width / 2;
      this._turnPageBy(isRightHalf ? 2 : -2);
    });

    // 乐谱浮条收折/展开（收折后 100% 无遮挡看谱）
    const scoreBar = this.root.querySelector("#stage-score-bar");
    const restoreBtn = this.root.querySelector("#stage-score-bar-restore");
    this.root.querySelector("#stage-score-bar-collapse").addEventListener("click", () => {
      this._scoreBarCollapsed = true;
      scoreBar.hidden = true;
      restoreBtn.hidden = false;
      this._schedulePdfRender(30);
    });
    restoreBtn.addEventListener("click", () => {
      this._scoreBarCollapsed = false;
      scoreBar.hidden = false;
      restoreBtn.hidden = true;
      this._schedulePdfRender(30);
    });

    // ResizeObserver 自动感知琴键缩放或屏幕旋转，实时重新铺满琴键以外全部空间
    if (typeof ResizeObserver !== "undefined") {
      this._scoreResizeObs = new ResizeObserver(() => {
        if (this.scoreMode && this.pdfDoc) {
          this._schedulePdfRender(90);
        }
      });
      this._scoreResizeObs.observe(pagesViewport);
    }

    // 实时五线谱演奏流：回放 / 导出 MIDI / 导出 PDF / 清空
    this.root.querySelector("#stage-replay-btn").addEventListener("click", () => this._toggleReplay());
    this.root.querySelector("#stage-export-midi").addEventListener("click", () => {
      try {
        const fn = exportMidiFile(this.rawMidiLog, "Jellyfish Studio Live");
        this.notify?.(`已导出 MIDI：${fn}`);
      } catch (err) {
        this.notify?.(err.message, "error");
      }
    });
    this.root.querySelector("#stage-export-pdf").addEventListener("click", async () => {
      const btn = this.root.querySelector("#stage-export-pdf");
      btn.disabled = true;
      try {
        const fn = await exportScorePdfFile(this.phraseHistory, { tuningA4: this.audio.tuningA4 });
        this.notify?.(`已导出高清乐谱 PDF：${fn}`);
      } catch (err) {
        this.notify?.(`PDF 导出失败：${err.message}`, "error");
      } finally {
        btn.disabled = this.phraseHistory.length === 0;
      }
    });
    this.root.querySelector("#stage-clear-history").addEventListener("click", () => this._clearCapture());

    // 440 / 442 Hz
    const tuningBtn = this.root.querySelector("#stage-tuning-btn");
    tuningBtn.addEventListener("click", () => {
      const next = this.audio.tuningA4 === 440 ? 442 : 440;
      this.audio.setTuning(next);
      tuningBtn.textContent = `${next} Hz`;
      tuningBtn.classList.toggle("is-active", next === 442);
      this.notify?.(`A4 = ${next} Hz`);
    });

    // 声场三档（Dry / Salon / Hall）
    const spaces = [
      { id: "dry", label: "Dry" },
      { id: "salon", label: "Salon" },
      { id: "hall", label: "Hall" },
    ];
    let spaceIdx = 1;
    const spaceBtn = this.root.querySelector("#stage-space-btn");
    spaceBtn.addEventListener("click", () => {
      spaceIdx = (spaceIdx + 1) % spaces.length;
      const sp = spaces[spaceIdx];
      this.audio.setSpace(sp.id);
      spaceBtn.textContent = sp.label;
      spaceBtn.classList.toggle("is-active", sp.id !== "dry");
    });

    // 动态力度（pp—ff vs mf）
    const leverBtn = this.root.querySelector("#stage-lever-btn");
    leverBtn.addEventListener("click", () => {
      const next = !this.keyboard.leverVelocityEnabled;
      this.keyboard.setLeverVelocity(next);
      leverBtn.textContent = next ? "pp—ff" : "mf";
      leverBtn.classList.toggle("is-active", next);
    });

    // 滑奏开关（gliss.）
    const glissBtn = this.root.querySelector("#stage-gliss-btn");
    glissBtn.addEventListener("click", () => {
      const next = !this.keyboard.glissandoEnabled;
      this.keyboard.setGlissando(next);
      glissBtn.classList.toggle("is-active", next);
    });

    // 单指跨缝双键开关（拇指/单指压在两键缝隙上同时响两音）
    const splitBtn = this.root.querySelector("#stage-splitkey-btn");
    splitBtn.addEventListener("click", () => {
      const next = !this.keyboard.splitKeyEnabled;
      this.keyboard.setSplitKey(next);
      splitBtn.classList.toggle("is-active", next);
      this.notify?.(next ? "已开启单指跨缝双键（按键缝可同时发两音）" : "已切回严格单键触发");
    });

    // App 内一键防误触手势锁（控制 Safari 多指/三指/缩放拦截）
    const gestureLockBtn = this.root.querySelector("#stage-gesture-lock");
    gestureLockBtn.addEventListener("click", () => {
      this.gestureLockEnabled = !this.gestureLockEnabled;
      this.keyboard.setGestureLock(this.gestureLockEnabled);
      gestureLockBtn.classList.toggle("is-active", this.gestureLockEnabled);
      this.notify?.(
        this.gestureLockEnabled
          ? "已锁定防误触手势（屏蔽三指栏与双指缩放；iPad 四/五指退桌面请用系统引导式访问）"
          : "已关闭手势锁（恢复 Safari 默认多指手势）"
      );
    });

    // 纯享全屏
    const pureBtn = this.root.querySelector("#stage-pure-btn");
    pureBtn.addEventListener("click", () => {
      this.pureFullscreen = !this.pureFullscreen;
      document.body.classList.toggle("is-pure-stage", this.pureFullscreen);
      pureBtn.classList.toggle("is-active", this.pureFullscreen);
      window.setTimeout(() => {
        this.keyboard.applyLayout({ preserveCenter: true, save: false });
        if (this.scoreMode && this.pdfDoc) this._renderPdfPages();
      }, 60);
    });

    // 在演奏台区域受手势锁开关控制，拦截 Safari 多指手势（放行 PDF 谱架内的自由双指缩放）
    const stageCanvas = this.root.querySelector("#stage-canvas");
    const blockStageGesture = (e) => {
      if (!this.gestureLockEnabled) return;
      if (e.target.closest?.("#stage-score-pages")) return;
      e.preventDefault();
    };
    stageCanvas.addEventListener("gesturestart", blockStageGesture, { passive: false });
    stageCanvas.addEventListener("gesturechange", blockStageGesture, { passive: false });
    stageCanvas.addEventListener("gestureend", blockStageGesture, { passive: false });

    // 悬浮花体 Ped. 延音踏板
    const sustainBtn = this.root.querySelector("#stage-sustain-btn");
    const sustainLock = this.root.querySelector("#stage-sustain-lock");
    sustainBtn.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
    sustainBtn.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
    const syncSustain = () => {
      const active = this.sustainLocked || this.sustainMomentary;
      this.midi.triggerPedal(active, "touch");
      this.keyboard.syncExternalSustain(active, this.sustainLocked);
      sustainBtn.classList.toggle("is-down", active);
      sustainLock.classList.toggle("is-active", this.sustainLocked);
      if (!active) {
        this.sustainedMidis.clear();
        this._refreshHarmonyDisplay();
      }
    };
    sustainBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this._sustainPointerId = e.pointerId;
      this.sustainMomentary = true;
      syncSustain();
    });
    const endMomentaryIfMatch = (e) => {
      if (this._sustainPointerId === null || e.pointerId !== this._sustainPointerId) return;
      this._sustainPointerId = null;
      if (!this.sustainMomentary) return;
      this.sustainMomentary = false;
      syncSustain();
    };
    window.addEventListener("pointerup", endMomentaryIfMatch);
    window.addEventListener("pointercancel", endMomentaryIfMatch);
    sustainLock.addEventListener("click", () => {
      this.sustainLocked = !this.sustainLocked;
      syncSustain();
    });

    // 音区快捷锚点
    this.root.querySelectorAll("[data-anchor-midi]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.keyboard.centerOnMidi(Number(btn.dataset.anchorMidi), true);
      });
    });

    // 双排 88 键 / 单排 1:1 切换
    this.root.querySelectorAll("[data-kb-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.keyboard.setViewMode(btn.dataset.kbMode);
        this.syncKeyboardModeUi(btn.dataset.kbMode);
      });
    });

    // 半屏大键快捷
    const halfBtn = this.root.querySelector("#stage-halfscreen-btn");
    halfBtn.addEventListener("click", () => {
      const nextRatio = this.keyboard.zoomRatio > 0.85 ? 0.48 : 1.0;
      this.keyboard.applyZoom(nextRatio, { preserveCenter: true, save: true });
      const slider = document.getElementById("dock-zoom-slider");
      if (slider) slider.value = String(Math.round(nextRatio * 100));
      halfBtn.classList.toggle("is-active", nextRatio > 0.85);
      if (this.scoreMode && this.pdfDoc) {
        window.setTimeout(() => this._renderPdfPages(), 90);
      }
    });

    window.addEventListener("resize", () => {
      if (this.scoreMode && this.pdfDoc) {
        this._renderPdfPages();
      }
    });
  }

  _setScoreMode(flag) {
    this.scoreMode = Boolean(flag);
    document.body.classList.toggle("is-score-theater", this.scoreMode);
    this.root.querySelector("#stage-score-toggle")?.classList.toggle("is-active", this.scoreMode);
    this.root.querySelector("#stage-art-center").hidden = this.scoreMode;
    this.root.querySelector("#stage-score-stand").hidden = !this.scoreMode;

    // 切换后立即让键盘和 CSS 变量刷新高度，确保乐谱精确占满琴键上方 100% 空间
    window.setTimeout(() => {
      this.keyboard.applyLayout({ preserveCenter: true, save: false });
      if (this.scoreMode) {
        if (!this.pdfDoc) {
          const sel = this.root.querySelector("#stage-score-select");
          if (this.scores.length > 0) {
            const first = this.scores[0];
            if (sel) sel.value = `db:${first.id}`;
            this._openPdfSource(withBase(`/api/scores/${first.id}/file`), first.title);
          } else if (this.mountedScores.length > 0) {
            const firstM = this.mountedScores[0];
            if (sel) sel.value = `mount:${firstM.token}`;
            this._openPdfSource(withBase(`/api/mounted-scores/${firstM.token}/file`), firstM.title);
          }
        } else {
          this._schedulePdfRender(30);
        }
      }
    }, 50);
  }

  async _syncLocalFilesToServer(files) {
    let uploaded = 0;
    let latestScores = null;
    for (const f of files) {
      if (f.size > 58 * 1024 * 1024) continue;
      // 去重：若曲库已存在同名同大小文件则跳过重复上传
      const exists = this.scores.some((s) => s.original_name === f.name && Number(s.file_size) === f.size);
      if (exists) continue;
      try {
        const res = await fetch(withBase("/api/scores/upload"), {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/pdf",
            "X-Score-Filename": encodeURIComponent(f.name),
            "X-Score-Category": "forscore",
          },
          body: f,
        });
        if (res.ok) {
          const data = await res.json();
          if (data.ok && Array.isArray(data.scores)) {
            latestScores = data.scores;
            uploaded += 1;
          }
        }
      } catch {
        // 离线或未连上家里的电脑时静默保留本地预览，不报错打扰演奏
        break;
      }
    }
    if (uploaded > 0 && latestScores) {
      this.scores = latestScores;
      this._rebuildScoreSelect();
      this.onScoresUpdated?.(latestScores);
      this.notify?.(`已将 ${uploaded} 本乐谱同步存入 Jellyfish 曲库`);
    }
  }

  _schedulePdfRender(delayMs = 50) {
    window.clearTimeout(this._pdfResizeTimer);
    this._pdfResizeTimer = window.setTimeout(() => {
      this._renderPdfPages();
    }, delayMs);
  }

  async _openPdfSource(url, title = "") {
    if (!window.pdfjsLib) {
      this.notify?.("PDF 引擎尚未加载", "error");
      return;
    }
    try {
      const loadingTask = window.pdfjsLib.getDocument({ url, withCredentials: true });
      this.pdfDoc = await loadingTask.promise;
      this.pdfTotal = this.pdfDoc.numPages;
      this.pdfPage = 1;
      this.pdfZoom = 1.0;
      const resetBtn = this.root.querySelector("#stage-pdf-zoom-reset");
      if (resetBtn) resetBtn.textContent = "100%";
      this.pdfTitle = title;
      this.root.querySelector("#stage-score-empty").hidden = true;
      this.root.querySelector("#stage-score-canvas-pair").hidden = false;
      await this._renderPdfPages();
    } catch (err) {
      this.notify?.(`PDF 加载失败：${err.message}`, "error");
    }
  }

  _turnPageBy(pageDelta) {
    if (!this.pdfDoc) return;
    const next = Math.max(1, Math.min(this.pdfTotal, this.pdfPage + pageDelta));
    if (next !== this.pdfPage) {
      this.pdfPage = next;
      const vp = this.root.querySelector("#stage-score-pages");
      if (vp) {
        vp.scrollTop = 0;
        vp.scrollLeft = 0;
      }
      this._renderPdfPages();
    }
  }

  _turnPage(delta) {
    const step = this.scoreSpread === 2 ? 2 : 1;
    this._turnPageBy(delta * step);
  }

  async _renderSingleCanvas(pageNum, canvas, baseFitW, baseFitH, gen) {
    const page = await this.pdfDoc.getPage(pageNum);
    if (gen !== this._pdfRenderGen) return;

    const baseVp = page.getViewport({ scale: 1 });
    // 100% 基准严格按原比例铺满可用空间，再乘以用户自由缩放倍数 pdfZoom，绝不拉伸变形
    const fitScale = Math.min(baseFitW / baseVp.width, baseFitH / baseVp.height);
    const cssScale = Math.max(0.25, Math.min(4.5, fitScale * this.pdfZoom));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const renderVp = page.getViewport({ scale: cssScale * dpr });

    const cssW = Math.round(baseVp.width * cssScale);
    const cssH = Math.round(baseVp.height * cssScale);

    canvas.width = Math.max(1, Math.floor(renderVp.width));
    canvas.height = Math.max(1, Math.floor(renderVp.height));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext("2d", { alpha: false });
    const task = page.render({ canvasContext: ctx, viewport: renderVp });
    this._pdfRenderTasks.push(task);
    try {
      await task.promise;
    } catch (err) {
      if (err?.name !== "RenderingCancelledException") {
        throw err;
      }
    }
  }

  async _renderPdfPages() {
    if (!this.pdfDoc) return;
    const host = this.root.querySelector("#stage-score-pages");
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 60) return;

    // 取消未完成的旧渲染任务，确保每次缩放/翻页/调整键盘尺寸 100% 即刻生效不被吞掉
    this._pdfRenderGen += 1;
    const gen = this._pdfRenderGen;
    for (const t of this._pdfRenderTasks) {
      try {
        t.cancel();
      } catch {
        // ignore
      }
    }
    this._pdfRenderTasks = [];

    const slot2 = this.root.querySelector("#stage-page-slot-2");
    const c1 = this.root.querySelector("#stage-pdf-canvas-1");
    const c2 = this.root.querySelector("#stage-pdf-canvas-2");
    const readout = this.root.querySelector("#stage-pdf-page-readout");
    const pair = this.root.querySelector("#stage-score-canvas-pair");

    const showSecond = this.scoreSpread === 2 && this.pdfPage + 1 <= this.pdfTotal;
    slot2.hidden = !showSecond;

    const availH = Math.max(100, rect.height - 10);
    const availW = showSecond ? Math.max(120, (rect.width - 20) / 2) : Math.max(160, rect.width - 12);

    await this._renderSingleCanvas(this.pdfPage, c1, availW, availH, gen);
    if (gen !== this._pdfRenderGen) return;
    if (showSecond) {
      await this._renderSingleCanvas(this.pdfPage + 1, c2, availW, availH, gen);
      if (gen !== this._pdfRenderGen) return;
    }

    pair.classList.toggle("is-zoomed", this.pdfZoom > 1.02);

    if (readout) {
      readout.textContent = showSecond
        ? `P.${this.pdfPage}–${this.pdfPage + 1} / ${this.pdfTotal}`
        : `P.${this.pdfPage} / ${this.pdfTotal}`;
    }
  }

  _midiToStaffNote(midi) {
    const spec = PC_STAFF_SPEC[midi % 12];
    const octave = Math.floor(midi / 12) - 1;
    const clef = midi < 60 ? "bass" : "treble";
    return { letter: spec.letter, octave, accidental: spec.acc, clef, midi };
  }

  _recordPlayedNoteOn(midi, velocity) {
    if (this._isReplaying) return;
    const now = performance.now();
    this.rawMidiLog.push({ t: now, type: "noteon", midi, velocity });
    if (this.rawMidiLog.length > 4000) this.rawMidiLog.shift();

    // 80ms 内同时按下的多个音自动归并到同一和弦拍，构成清晰的连续乐谱流
    const noteObj = this._midiToStaffNote(midi);
    const last = this.phraseHistory[this.phraseHistory.length - 1];
    if (last && now - last.t <= 80 && !last.notes.some((n) => n.midi === midi)) {
      last.notes.push(noteObj);
      last.notes.sort((a, b) => a.midi - b.midi);
    } else {
      this.phraseHistory.push({ t: now, notes: [noteObj] });
      if (this.phraseHistory.length > 400) this.phraseHistory.shift();
    }
    this._syncCaptureBar();
  }

  _recordPlayedNoteOff(midi) {
    if (this._isReplaying || this.rawMidiLog.length === 0) return;
    this.rawMidiLog.push({ t: performance.now(), type: "noteoff", midi });
  }

  _recordPedal(down) {
    if (this._isReplaying || this.rawMidiLog.length === 0) return;
    this.rawMidiLog.push({ t: performance.now(), type: "pedal", down: Boolean(down) });
  }

  _syncCaptureBar() {
    const cntEl = this.root.querySelector("#stage-capture-count");
    const has = this.phraseHistory.length > 0;
    if (cntEl) {
      const noteSum = this.phraseHistory.reduce((acc, ev) => acc + ev.notes.length, 0);
      cntEl.textContent = has ? `${this.phraseHistory.length} beats · ${noteSum} notes` : "0 notes";
    }
    const replayBtn = this.root.querySelector("#stage-replay-btn");
    const midBtn = this.root.querySelector("#stage-export-midi");
    const pdfBtn = this.root.querySelector("#stage-export-pdf");
    const clrBtn = this.root.querySelector("#stage-clear-history");
    if (replayBtn) replayBtn.disabled = !has && !this._isReplaying;
    if (midBtn) midBtn.disabled = this.rawMidiLog.length === 0;
    if (pdfBtn) pdfBtn.disabled = !has;
    if (clrBtn) clrBtn.disabled = !has;
  }

  _clearCapture() {
    this._stopReplay();
    this.rawMidiLog = [];
    this.phraseHistory = [];
    this._syncCaptureBar();
    this._renderHistoryStaff();
  }

  _stopReplay() {
    for (const id of this._replayTimers) window.clearTimeout(id);
    this._replayTimers = [];
    if (this._isReplaying) {
      this._isReplaying = false;
      this.audio.setSustain(false);
      for (let m = 21; m <= 108; m++) {
        if (this.heldMidis.has(m)) this.midi.triggerNoteOff(m, "replay");
      }
      const btn = this.root.querySelector("#stage-replay-btn");
      if (btn) {
        btn.textContent = "▶";
        btn.classList.remove("is-active");
      }
      this._syncCaptureBar();
    }
  }

  _toggleReplay() {
    if (this._isReplaying) {
      this._stopReplay();
      return;
    }
    if (this.rawMidiLog.length === 0) return;
    this._isReplaying = true;
    const btn = this.root.querySelector("#stage-replay-btn");
    if (btn) {
      btn.textContent = "■";
      btn.classList.add("is-active");
    }

    const t0 = this.rawMidiLog[0].t;
    let maxDelay = 0;
    for (const ev of this.rawMidiLog) {
      const delay = Math.max(0, Math.round(ev.t - t0));
      if (delay > maxDelay) maxDelay = delay;
      const tid = window.setTimeout(() => {
        if (!this._isReplaying) return;
        if (ev.type === "noteon") {
          this.midi.triggerNoteOn(ev.midi, ev.velocity ?? 0.72, "replay");
        } else if (ev.type === "noteoff") {
          this.midi.triggerNoteOff(ev.midi, "replay");
        } else if (ev.type === "pedal") {
          this.audio.setSustain(ev.down);
        }
      }, delay);
      this._replayTimers.push(tid);
    }

    const endTid = window.setTimeout(() => this._stopReplay(), maxDelay + 700);
    this._replayTimers.push(endTid);
  }

  _bindMidi() {
    this.midi.on("noteon", ({ midi, velocity, source }) => {
      this.heldMidis.add(midi);
      if (this.sustainLocked || this.sustainMomentary || this.audio.sustainDown) {
        this.sustainedMidis.add(midi);
      }
      if (source !== "demo") {
        this._recordPlayedNoteOn(midi, velocity);
      }
      this._pulseJellyfish(midi, velocity);
      this._flashDynamicLayer(this.audio.lastDynamicLayer || (velocity < 0.44 ? "pp" : velocity > 0.78 ? "ff" : "mf"));
      this._refreshHarmonyDisplay();

      if (this.scoreMode && this.pdfDoc && source === "midi" && midi === 21) {
        this._turnPage(1);
      }
    });

    this.midi.on("noteoff", ({ midi, source }) => {
      this.heldMidis.delete(midi);
      if (!this.audio.sustainDown) {
        this.sustainedMidis.delete(midi);
      }
      if (source !== "demo") {
        this._recordPlayedNoteOff(midi);
      }
      this._refreshHarmonyDisplay();
    });

    this.midi.on("pedal", ({ down, source }) => {
      if (source !== "demo") {
        this._recordPedal(down);
      }
      const btn = this.root.querySelector("#stage-sustain-btn");
      btn?.classList.toggle("is-down", down || this.sustainLocked);
      this.keyboard.syncExternalSustain(down || this.sustainLocked, this.sustainLocked);
      if (down && source === "midi" && this.scoreMode && this.pdfDoc) {
        const now = performance.now();
        if (now - this._lastPedalTapAt < 420) {
          this._turnPage(1);
        }
        this._lastPedalTapAt = now;
      }
      if (!down && !this.sustainLocked) {
        this.sustainedMidis.clear();
        this._refreshHarmonyDisplay();
      }
    });
  }

  _flashDynamicLayer(layer) {
    const meter = this.root.querySelector("#stage-dyn-meter");
    if (!meter) return;
    meter.querySelectorAll("[data-dyn]").forEach((el) => {
      el.classList.toggle("is-lit", el.dataset.dyn === layer);
    });
    window.clearTimeout(this._dynTimer);
    this._dynTimer = window.setTimeout(() => {
      meter.querySelectorAll("[data-dyn]").forEach((el) => el.classList.remove("is-lit"));
    }, 850);
  }

  _pulseJellyfish(midi, velocity) {
    const wrap = this.root.querySelector("#stage-jellyfish-wrap");
    if (!wrap) return;
    const norm = Math.max(0, Math.min(1, (midi - 21) / 87));
    const glowA = norm < 0.38 ? "#5eb8ff" : norm < 0.72 ? "#9ce2ff" : "#f0ca7d";
    const glowB = norm < 0.5 ? "#dff2ff" : "#fff5e2";
    const glowC = norm < 0.45 ? "#4a78c2" : "#d1a158";
    wrap.style.setProperty("--jf-glow-a", glowA);
    wrap.style.setProperty("--jf-glow-b", glowB);
    wrap.style.setProperty("--jf-glow-c", glowC);
    wrap.style.setProperty("--jf-energy", String((0.45 + velocity * 0.55).toFixed(2)));

    wrap.classList.remove("is-pulsing");
    void wrap.offsetWidth;
    wrap.classList.add("is-pulsing");

    window.clearTimeout(this._pulseTimer);
    this._pulseTimer = window.setTimeout(() => {
      wrap.classList.remove("is-pulsing");
    }, 950);
  }

  _refreshHarmonyDisplay() {
    const activeSet = new Set([...this.heldMidis, ...this.sustainedMidis]);
    const sorted = Array.from(activeSet).sort((a, b) => a - b);

    const chordEl = this.root.querySelector("#stage-chord-name");
    const notesEl = this.root.querySelector("#stage-notes-strip");
    if (!chordEl || !notesEl) return;

    window.clearTimeout(this._clearStaffTimer);

    if (sorted.length > 0) {
      chordEl.textContent = detectChordName(sorted);
      chordEl.classList.add("is-lit");
      notesEl.textContent = sorted
        .map((m) => midiToNoteName(m).replace("#", "♯").replace("b", "♭"))
        .join("  ·  ");
      if (this.showStaff && !this.scoreMode) {
        this._renderHistoryStaff();
      }
    } else {
      chordEl.classList.remove("is-lit");
      this._clearStaffTimer = window.setTimeout(() => {
        if (this.heldMidis.size === 0 && this.sustainedMidis.size === 0) {
          chordEl.textContent = "Jellyfish";
          notesEl.textContent = "Steinway 88 · pp / mf / ff";
        }
      }, 1600);
    }
  }

  _renderLiveStaff() {
    this._renderHistoryStaff();
  }

  _renderHistoryStaff() {
    const mount = this.root.querySelector("#stage-staff-mount");
    if (!mount) return;
    const windowSize = 10;
    const slice = this.phraseHistory.slice(-windowSize);
    const events = slice.map((ev, idx) => ({
      notes: ev.notes,
      state: idx === slice.length - 1 ? "active" : "pending",
    }));
    renderStaffSvg(mount, {
      clef: "grand",
      keySig: "C",
      width: 780,
      fixedSlots: windowSize,
      barEvery: 4,
      events,
      showGuideHints: false,
    });
  }
}
