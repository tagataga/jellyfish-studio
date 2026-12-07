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
  constructor({ rootEl, midiBridge, audioEngine, keyboardView, notify }) {
    this.root = rootEl;
    this.midi = midiBridge;
    this.audio = audioEngine;
    this.keyboard = keyboardView;
    this.notify = notify;

    this.scores = [];
    this.heldMidis = new Set();
    this.sustainedMidis = new Set();
    this.sustainLocked = false;
    this.sustainMomentary = false;
    this.showStaff = true;
    this.scoreMode = false;
    this.scoreSpread = 2; // 2 = 双页并排，1 = 单页放大
    this.pureFullscreen = false;

    // 迷你谱架 PDF.js 状态
    this.pdfDoc = null;
    this.pdfPage = 1;
    this.pdfTotal = 0;
    this.pdfTitle = "";
    this._pdfRendering = false;
    this._localObjectUrl = null;
    this._lastPedalTapAt = 0;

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

  setScores(scores) {
    this.scores = Array.isArray(scores) ? scores : [];
    const sel = this.root.querySelector("#stage-score-select");
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML =
      `<option value="">— 选择乐谱库 PDF (${this.scores.length}) —</option>` +
      this.scores
        .map((s) => `<option value="${s.id}">${s.title}${s.composer ? " · " + s.composer : ""}</option>`)
        .join("");
    if (prev) sel.value = prev;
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
    this.audio.setSustain(Boolean(down));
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

            <!-- 纯享全屏图标 -->
            <button type="button" class="jf-pill jf-pill--icon" id="stage-pure-btn" title="Zen Fullscreen / 纯享全屏">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45">
                <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/>
              </svg>
            </button>
          </div>
        </div>

        <!-- 中央主区 A：一笔画水母 + 实时发光大谱表 -->
        <div class="stage-center" id="stage-art-center">
          <div class="stage-jellyfish-wrap" id="stage-jellyfish-wrap">
            ${buildOneLineJellyfishSvg("stage-jf")}
          </div>
          <div class="stage-staff-glass" id="stage-staff-glass">
            <div class="stage-staff-mount" id="stage-staff-mount"></div>
          </div>
        </div>

        <!-- 中央主区 B：双页迷你乐谱架（Score Stand，点击 Score 图标即刻切换） -->
        <div class="stage-score-stand" id="stage-score-stand" hidden>
          <div class="score-stand-bar">
            <div class="score-stand-left">
              <select id="stage-score-select" class="field-input field-input--xs score-select"></select>
              <button type="button" class="jf-chip" id="stage-score-local-btn" title="Open Local PDF / 打开本地 PDF">+ PDF</button>
              <input type="file" id="stage-score-file-input" accept="application/pdf,.pdf" hidden />
            </div>

            <div class="score-stand-mid">
              <button type="button" class="jf-chip" id="stage-pdf-prev" aria-label="Previous page">‹</button>
              <span class="score-page-readout tabular" id="stage-pdf-page-readout">—</span>
              <button type="button" class="jf-chip" id="stage-pdf-next" aria-label="Next page">›</button>
            </div>

            <div class="score-stand-right">
              <div class="mode-seg mode-seg--xs" role="group" aria-label="Page spread">
                <button type="button" class="mode-seg__btn" data-spread="1" title="Single Page">1P</button>
                <button type="button" class="mode-seg__btn is-active" data-spread="2" title="Two Pages Side-by-Side">2P</button>
              </div>
              <button type="button" class="jf-chip" id="stage-score-close" title="Close Score Stand">✕</button>
            </div>
          </div>

          <div class="score-stand-pages" id="stage-score-pages">
            <div class="score-empty-hint" id="stage-score-empty">
              <p>选择上方谱库曲目，或点 <strong>+ PDF</strong> 现场载入本地/IMSLP 乐谱</p>
              <p class="muted-note">横屏默认双页并排 · 轻点左/右谱面或按 FP-30X 最低音 A0 即可翻页</p>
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
        </div>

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
  }

  _bindEvents() {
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

    // 选择谱库 PDF
    const scoreSel = this.root.querySelector("#stage-score-select");
    scoreSel.addEventListener("change", () => {
      const id = Number(scoreSel.value);
      const found = this.scores.find((s) => s.id === id);
      if (found) {
        this._openPdfSource(withBase(`/api/scores/${found.id}/file`), found.title);
      }
    });

    // 本地/iPad 现场选择任意 PDF
    const localBtn = this.root.querySelector("#stage-score-local-btn");
    const fileInput = this.root.querySelector("#stage-score-file-input");
    localBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      if (this._localObjectUrl) URL.revokeObjectURL(this._localObjectUrl);
      this._localObjectUrl = URL.createObjectURL(f);
      this._openPdfSource(this._localObjectUrl, f.name);
      fileInput.value = "";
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

    this.root.querySelector("#stage-pdf-prev").addEventListener("click", () => this._turnPage(-1));
    this.root.querySelector("#stage-pdf-next").addEventListener("click", () => this._turnPage(1));
    // 点击左侧谱面翻上一页，点击右侧谱面翻下一页（单页时点左 35% 翻上页、右 65% 翻下页）
    this.root.querySelector("#stage-page-slot-1").addEventListener("click", (e) => {
      if (this.scoreSpread === 2) {
        this._turnPage(-1);
      } else {
        const rect = e.currentTarget.getBoundingClientRect();
        this._turnPage(e.clientX - rect.left < rect.width * 0.35 ? -1 : 1);
      }
    });
    this.root.querySelector("#stage-page-slot-2").addEventListener("click", () => this._turnPage(1));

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

    // 悬浮花体 Ped. 延音踏板
    const sustainBtn = this.root.querySelector("#stage-sustain-btn");
    const sustainLock = this.root.querySelector("#stage-sustain-lock");
    const syncSustain = () => {
      const active = this.sustainLocked || this.sustainMomentary;
      this.audio.setSustain(active);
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
      try {
        sustainBtn.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this.sustainMomentary = true;
      syncSustain();
    });
    const endMomentary = () => {
      if (!this.sustainMomentary) return;
      this.sustainMomentary = false;
      syncSustain();
    };
    sustainBtn.addEventListener("pointerup", endMomentary);
    sustainBtn.addEventListener("pointercancel", endMomentary);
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
    this.root.querySelector("#stage-score-toggle")?.classList.toggle("is-active", this.scoreMode);
    this.root.querySelector("#stage-art-center").hidden = this.scoreMode;
    this.root.querySelector("#stage-score-stand").hidden = !this.scoreMode;

    // 首次开启乐谱架若还没选曲且谱库有曲，自动打开第一本乐谱省去多余点击
    if (this.scoreMode && !this.pdfDoc && this.scores.length > 0) {
      const first = this.scores[0];
      const sel = this.root.querySelector("#stage-score-select");
      if (sel) sel.value = String(first.id);
      this._openPdfSource(withBase(`/api/scores/${first.id}/file`), first.title);
    } else if (this.scoreMode && this.pdfDoc) {
      window.setTimeout(() => this._renderPdfPages(), 60);
    }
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
      this.pdfTitle = title;
      this.root.querySelector("#stage-score-empty").hidden = true;
      this.root.querySelector("#stage-score-canvas-pair").hidden = false;
      await this._renderPdfPages();
    } catch (err) {
      this.notify?.(`PDF 加载失败：${err.message}`, "error");
    }
  }

  _turnPage(delta) {
    if (!this.pdfDoc) return;
    const step = this.scoreSpread === 2 ? 2 : 1;
    const next = Math.max(1, Math.min(this.pdfTotal, this.pdfPage + delta * step));
    if (next !== this.pdfPage) {
      this.pdfPage = next;
      this._renderPdfPages();
    }
  }

  async _renderSingleCanvas(pageNum, canvas, availW, availH) {
    const page = await this.pdfDoc.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1 });
    const fitScale = Math.min(availW / baseVp.width, availH / baseVp.height);
    const cssScale = Math.max(0.25, Math.min(2.6, fitScale));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const renderVp = page.getViewport({ scale: cssScale * dpr });

    canvas.width = Math.floor(renderVp.width);
    canvas.height = Math.floor(renderVp.height);
    canvas.style.width = `${Math.floor(baseVp.width * cssScale)}px`;
    canvas.style.height = `${Math.floor(baseVp.height * cssScale)}px`;

    const ctx = canvas.getContext("2d", { alpha: false });
    await page.render({ canvasContext: ctx, viewport: renderVp }).promise;
  }

  async _renderPdfPages() {
    if (!this.pdfDoc || this._pdfRendering) return;
    const host = this.root.querySelector("#stage-score-pages");
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 60) return;

    this._pdfRendering = true;
    try {
      const slot1 = this.root.querySelector("#stage-page-slot-1");
      const slot2 = this.root.querySelector("#stage-page-slot-2");
      const c1 = this.root.querySelector("#stage-pdf-canvas-1");
      const c2 = this.root.querySelector("#stage-pdf-canvas-2");
      const readout = this.root.querySelector("#stage-pdf-page-readout");

      const showSecond = this.scoreSpread === 2 && this.pdfPage + 1 <= this.pdfTotal;
      slot2.hidden = !showSecond;

      const availH = Math.max(80, rect.height - 8);
      const availW = showSecond ? Math.max(120, (rect.width - 18) / 2) : Math.max(160, rect.width - 12);

      await this._renderSingleCanvas(this.pdfPage, c1, availW, availH);
      if (showSecond) {
        await this._renderSingleCanvas(this.pdfPage + 1, c2, availW, availH);
      }

      if (readout) {
        readout.textContent = showSecond
          ? `P.${this.pdfPage}–${this.pdfPage + 1} / ${this.pdfTotal}`
          : `P.${this.pdfPage} / ${this.pdfTotal}`;
      }
    } finally {
      this._pdfRendering = false;
    }
  }

  _bindMidi() {
    this.midi.on("noteon", ({ midi, velocity, source }) => {
      this.heldMidis.add(midi);
      if (this.sustainLocked || this.sustainMomentary || this.audio.sustainDown) {
        this.sustainedMidis.add(midi);
      }
      this._pulseJellyfish(midi, velocity);
      this._flashDynamicLayer(this.audio.lastDynamicLayer || (velocity < 0.44 ? "pp" : velocity > 0.78 ? "ff" : "mf"));
      this._refreshHarmonyDisplay();

      // 演奏台看谱时支持 FP-30X 最低音 A0 免抬手翻页
      if (this.scoreMode && this.pdfDoc && source === "midi" && midi === 21) {
        this._turnPage(1);
      }
    });

    this.midi.on("noteoff", ({ midi }) => {
      this.heldMidis.delete(midi);
      if (!this.audio.sustainDown) {
        this.sustainedMidis.delete(midi);
      }
      this._refreshHarmonyDisplay();
    });

    this.midi.on("pedal", ({ down }) => {
      const btn = this.root.querySelector("#stage-sustain-btn");
      btn?.classList.toggle("is-down", down || this.sustainLocked);
      this.keyboard.syncExternalSustain(down || this.sustainLocked, this.sustainLocked);
      if (down && this.scoreMode && this.pdfDoc) {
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
        this._renderLiveStaff(sorted);
      }
    } else {
      chordEl.classList.remove("is-lit");
      this._clearStaffTimer = window.setTimeout(() => {
        if (this.heldMidis.size === 0 && this.sustainedMidis.size === 0) {
          chordEl.textContent = "Jellyfish";
          notesEl.textContent = "Steinway 88 · pp / mf / ff";
          if (this.showStaff && !this.scoreMode) {
            this._renderLiveStaff([]);
          }
        }
      }, 1400);
    }
  }

  _renderLiveStaff(sortedMidis) {
    const mount = this.root.querySelector("#stage-staff-mount");
    if (!mount) return;
    const notes = sortedMidis.slice(0, 8).map((m) => {
      const spec = PC_STAFF_SPEC[m % 12];
      const octave = Math.floor(m / 12) - 1;
      const clef = m < 60 ? "bass" : "treble";
      return { letter: spec.letter, octave, accidental: spec.acc, clef, midi: m };
    });
    renderStaffSvg(mount, {
      clef: "grand",
      keySig: "C",
      events: notes.length > 0 ? [{ notes, state: "active" }] : [],
      showGuideHints: false,
    });
  }
}
