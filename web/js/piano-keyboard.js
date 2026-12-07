/**
 * Jellyfish Studio · 双模态 88 键施坦威交互键盘（A0=21 ~ C8=108）
 * 模式 1（zoom）：单排严格等比例锁定（WHITE_KEY_ASPECT = 4.85），最高平滑放大至横屏 50% 高度，附带 88 键全景导览条
 * 模式 2（dual88）：上下两排全 88 键模式（上排 C4–C8 高音 29 白键 / 下排 A0–B3 低音 23 白键，两排白键严格等宽，
 *                 下排左侧内置一体成型花体 Ped. 延音踏板，零横向滚动、双手全音域直弹）
 * - 还原真琴黑键非对称物理偏移（C#/D# 与 F#/G#/A#）
 * - 10 指独立 PointerId 多点触控 + 杠杆 Y 轴力度 + 可选滑奏 + 防误触滚屏
 */

import { midiToNoteName } from "./audio-engine.js";

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

const BLACK_KEY_OFFSETS = {
  1: -0.075, // C#
  3: 0.075,  // D#
  6: -0.095, // F#
  8: 0.0,    // G#
  10: 0.095, // A#
};

const WHITE_KEY_ASPECT = 4.85;
const WHITE_KEY_COUNT = 52;
const DUAL_UPPER_WHITE_COUNT = 29; // C4 (60) .. C8 (108)
const DUAL_LOWER_WHITE_COUNT = 23; // A0 (21) .. B3 (59)
const MIN_KEY_HEIGHT = 114;

const ZOOM_STORAGE_KEY = "jellyfish_keyboard_zoom_v1";
const MODE_STORAGE_KEY = "jellyfish_keyboard_mode_v1";

export class PianoKeyboardView {
  constructor(container, midiBridge, options = {}) {
    this.container = container;
    this.midi = midiBridge;
    this.minimapEl = options.minimapEl || null;
    this.onHeightChange = options.onHeightChange || null;
    this.onModeChange = options.onModeChange || null;
    this.onSustainChange = options.onSustainChange || null;

    this.keyEls = new Map(); // midi -> HTMLElement
    this.activePointers = new Map(); // pointerId -> Set<number>（支持单指跨缝同时按 2 键）
    this.midiHoldCounts = new Map(); // midi -> active touch count

    this.showKeyHints = false;
    this.glissandoEnabled = true;
    this.leverVelocityEnabled = true;
    this.gestureLockEnabled = true; // App 内一键开关：屏蔽 iPadOS Safari 多指误触手势
    this.splitKeyEnabled = true;    // 真琴物理：单指按在键缝上同时触发相邻两键（如拇指横按二度）

    this.viewMode = this._loadSavedMode(); // 'zoom' | 'dual88'
    this.zoomRatio = this._loadSavedZoom();
    this.currentHeight = 180;
    this.whiteKeyWidth = 38;

    this.sustainLocked = false;
    this.sustainMomentary = false;
    this._sustainPointerId = null;
    this._inlineSustainBtn = null;
    this._inlineSustainLock = null;

    this.scrollerEl = this.container.parentElement;
    this._minimapThumb = null;
    this._minimapDragging = false;
    this._minimapDragOffset = 0;

    this.render();
    this._renderMinimap();
    this._bindBridgeEvents();
    this._bindGlobalPointerLifecycle();
    this._bindScrollerSync();

    this.applyLayout({ preserveCenter: false, save: false });
    window.addEventListener("resize", () => {
      this.applyLayout({ preserveCenter: true, save: false });
    });
  }

  _loadSavedMode() {
    try {
      const m = localStorage.getItem(MODE_STORAGE_KEY);
      if (m === "dual88" || m === "zoom") return m;
    } catch {
      // ignore
    }
    return "zoom";
  }

  _loadSavedZoom() {
    try {
      const raw = localStorage.getItem(ZOOM_STORAGE_KEY);
      if (raw !== null) {
        const val = Number(raw);
        if (!Number.isNaN(val)) return Math.max(0, Math.min(1, val));
      }
    } catch {
      // ignore
    }
    const isLandscape = window.innerWidth > window.innerHeight && window.innerWidth >= 820;
    return isLandscape ? 0.68 : 0.25;
  }

  getMaxKeyHeight() {
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 800;
    const isLandscape = vw >= vh;
    const isPhoneLandscape = isLandscape && vh <= 540;
    // 手机矮横屏（如 S24 Ultra 横屏 412px 高）允许琴键最高占 58% 高度以保证真手指可弹；iPad 横屏上限 48%；竖屏 38%
    const maxRatio = isPhoneLandscape ? 0.58 : isLandscape ? 0.48 : 0.38;
    const minCap = isPhoneLandscape ? 185 : 210;
    return Math.max(minCap, Math.min(460, Math.round(vh * maxRatio)));
  }

  setViewMode(mode, { save = true } = {}) {
    const next = mode === "dual88" ? "dual88" : "zoom";
    if (this.viewMode === next) {
      this.applyLayout({ preserveCenter: false, save: false });
      return;
    }
    this.viewMode = next;
    if (save) {
      try {
        localStorage.setItem(MODE_STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
    this.render();
    this.applyLayout({ preserveCenter: false, save: false });
    if (next === "zoom") {
      window.setTimeout(() => this.centerMiddleC(false), 30);
    }
    this.onModeChange?.(next);
  }

  applyZoom(ratio, { preserveCenter = true, save = true } = {}) {
    const clamped = Math.max(0, Math.min(1, Number(ratio)));
    this.zoomRatio = clamped;
    if (save) {
      try {
        localStorage.setItem(ZOOM_STORAGE_KEY, clamped.toFixed(3));
      } catch {
        // ignore
      }
    }
    this.applyLayout({ preserveCenter, save: false });
  }

  applyLayout({ preserveCenter = true, save = false } = {}) {
    const scroller = this.scrollerEl;
    const dock = document.getElementById("piano-dock");
    dock?.classList.toggle("is-dual88", this.viewMode === "dual88");

    if (this.viewMode === "dual88") {
      const vw = scroller?.clientWidth || window.innerWidth || 1024;
      const vh = window.innerHeight || 800;
      const isLandscape = window.innerWidth >= window.innerHeight;
      const isPhoneLandscape = isLandscape && vh <= 540;
      // 手机矮横屏总高压缩至 168~236px，iPad 204~440px，竖屏 190~300px
      const minTotal = isPhoneLandscape ? 168 : isLandscape ? 204 : 190;
      const maxTotal = isPhoneLandscape
        ? Math.max(196, Math.round(vh * 0.56))
        : Math.max(240, Math.min(440, Math.round(vh * (isLandscape ? 0.46 : 0.38))));
      const totalH = Math.round(minTotal + (maxTotal - minTotal) * this.zoomRatio);

      // 窄屏竖屏手机（< 640px）给双排白键设最小舒适宽度 26px，避免 29 键挤成 13px 细条无法落指
      const minDualWhiteW = vw < 640 ? 26 : 0;
      const trackW = Math.max(vw, Math.round(DUAL_UPPER_WHITE_COUNT * minDualWhiteW));
      const whiteW = trackW / DUAL_UPPER_WHITE_COUNT;

      this.currentHeight = totalH;
      this.whiteKeyWidth = whiteW;

      this.container.style.height = `${totalH}px`;
      this.container.style.width = trackW > vw ? `${trackW}px` : "100%";
      this.container.style.minWidth = trackW > vw ? `${trackW}px` : "100%";
      this.container.style.setProperty("--white-key-w", `${whiteW.toFixed(2)}px`);
      this.container.style.setProperty("--key-h", `${Math.round(totalH / 2)}px`);

      if (scroller && trackW <= vw) scroller.scrollLeft = 0;
      this.onHeightChange?.({
        mode: "dual88",
        ratio: this.zoomRatio,
        height: totalH,
        whiteWidth: whiteW,
        visibleWhiteKeys: 52,
      });
      return;
    }

    // 单排严格等比例模式（Aspect-Ratio Locked）
    let centerFraction = 0.5;
    if (preserveCenter && scroller && this.container.offsetWidth > 0) {
      const oldCenter = scroller.scrollLeft + scroller.clientWidth / 2;
      centerFraction = Math.max(0, Math.min(1, oldCenter / this.container.offsetWidth));
    }

    const maxH = this.getMaxKeyHeight();
    const keyHeight = Math.round(MIN_KEY_HEIGHT + (maxH - MIN_KEY_HEIGHT) * this.zoomRatio);
    const whiteW = keyHeight / WHITE_KEY_ASPECT;
    const trackWidth = Math.round(whiteW * WHITE_KEY_COUNT);

    this.currentHeight = keyHeight;
    this.whiteKeyWidth = whiteW;

    this.container.style.height = `${keyHeight}px`;
    this.container.style.width = `${trackWidth}px`;
    this.container.style.minWidth = `${trackWidth}px`;
    this.container.style.setProperty("--white-key-w", `${whiteW.toFixed(2)}px`);
    this.container.style.setProperty("--key-h", `${keyHeight}px`);

    if (preserveCenter && scroller) {
      const targetLeft = centerFraction * trackWidth - scroller.clientWidth / 2;
      scroller.scrollLeft = Math.max(0, Math.min(trackWidth - scroller.clientWidth, targetLeft));
    }

    if (save) {
      try {
        localStorage.setItem(ZOOM_STORAGE_KEY, this.zoomRatio.toFixed(3));
      } catch {
        // ignore
      }
    }

    this._updateMinimapViewport();
    this.onHeightChange?.({
      mode: "zoom",
      ratio: this.zoomRatio,
      height: keyHeight,
      whiteWidth: whiteW,
      visibleWhiteKeys: scroller ? scroller.clientWidth / whiteW : 16,
    });
  }

  setGlissando(flag) {
    this.glissandoEnabled = Boolean(flag);
  }

  setLeverVelocity(flag) {
    this.leverVelocityEnabled = Boolean(flag);
  }

  setGestureLock(flag) {
    this.gestureLockEnabled = Boolean(flag);
    this.container.classList.toggle("is-gesture-unlocked", !this.gestureLockEnabled);
  }

  setSplitKey(flag) {
    this.splitKeyEnabled = Boolean(flag);
  }

  syncExternalSustain(down, locked = null) {
    if (locked !== null) this.sustainLocked = Boolean(locked);
    this._inlineSustainBtn?.classList.toggle("is-down", Boolean(down || this.sustainLocked));
    this._inlineSustainLock?.classList.toggle("is-active", this.sustainLocked);
  }

  _buildKeyRangeTrack(startMidi, endMidi, totalColumns, startColOffset = 0) {
    const track = document.createElement("div");
    track.className = "piano-track";

    const whiteMidis = [];
    for (let m = startMidi; m <= endMidi; m++) {
      if (!BLACK_PITCH_CLASSES.has(m % 12)) {
        whiteMidis.push(m);
      }
    }
    const whiteIndexByMidi = new Map(whiteMidis.map((m, idx) => [m, idx + startColOffset]));
    const whitePct = 100 / totalColumns;

    for (const m of whiteMidis) {
      const colIdx = whiteIndexByMidi.get(m);
      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--white";
      key.dataset.midi = String(m);
      key.style.left = `${colIdx * whitePct}%`;
      key.style.width = `${whitePct}%`;

      const noteName = midiToNoteName(m);
      key.setAttribute("aria-label", noteName);
      if (m === 21) {
        key.dataset.special = "page-turn";
        key.title = "A0";
      } else if (m === 60) {
        key.classList.add("piano-key--middle-c");
      }

      const labelEl = document.createElement("span");
      labelEl.className = "piano-key__note";
      labelEl.textContent = m % 12 === 0 || m === 21 ? noteName : "";

      const hintEl = document.createElement("span");
      hintEl.className = "piano-key__hint";

      key.append(hintEl, labelEl);
      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    const blackPct = whitePct * 0.60;
    for (let m = startMidi; m <= endMidi; m++) {
      const pc = m % 12;
      if (!BLACK_PITCH_CLASSES.has(pc)) continue;
      const prevColIdx = whiteIndexByMidi.get(m - 1);
      if (prevColIdx === undefined) continue;

      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--black";
      key.dataset.midi = String(m);
      const offsetRatio = BLACK_KEY_OFFSETS[pc] || 0;
      const seamCenter = (prevColIdx + 1) * whitePct;
      key.style.left = `${seamCenter - blackPct / 2 + offsetRatio * whitePct}%`;
      key.style.width = `${blackPct}%`;
      key.setAttribute("aria-label", midiToNoteName(m));

      const hintEl = document.createElement("span");
      hintEl.className = "piano-key__hint";
      key.appendChild(hintEl);

      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    return track;
  }

  render() {
    this.container.innerHTML = "";
    this.keyEls.clear();
    this._inlineSustainBtn = null;
    this._inlineSustainLock = null;

    const root = document.createElement("div");
    root.className = this.viewMode === "dual88" ? "piano-dual-shell" : "piano-single-shell";

    if (this.viewMode === "dual88") {
      // 上排：高音右手区 C4..C8（29 白键，100% 宽度）
      const upperRow = document.createElement("div");
      upperRow.className = "piano-tier piano-tier--upper";
      const upperTrack = this._buildKeyRangeTrack(60, 108, DUAL_UPPER_WHITE_COUNT, 0);
      upperRow.appendChild(upperTrack);

      // 下排：低音左手区 A0..B3（23 白键，严格与上排等宽），左侧 6 白键空位做成内置花体 Ped. 延音踏板
      const lowerRow = document.createElement("div");
      lowerRow.className = "piano-tier piano-tier--lower";
      const padCols = DUAL_UPPER_WHITE_COUNT - DUAL_LOWER_WHITE_COUNT; // 6 cols
      const lowerTrack = this._buildKeyRangeTrack(21, 59, DUAL_UPPER_WHITE_COUNT, padCols);

      const pedalBay = document.createElement("div");
      pedalBay.className = "dual-pedal-bay";
      pedalBay.style.width = `${(padCols / DUAL_UPPER_WHITE_COUNT) * 100}%`;
      pedalBay.innerHTML = `
        <button type="button" class="dual-ped-btn" aria-label="Sustain Pedal">
          <span class="ped-glyph">Ped.</span>
          <span class="ped-led"></span>
        </button>
        <button type="button" class="dual-ped-lock" title="Hold Ped." aria-label="Lock Sustain">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5">
            <rect x="3.5" y="7.2" width="9" height="6.8" rx="1.8"/>
            <path d="M5.5 7.2V5.1a2.5 2.5 0 0 1 5 0v2.1"/>
          </svg>
        </button>
      `;

      const pedBtn = pedalBay.querySelector(".dual-ped-btn");
      const pedLock = pedalBay.querySelector(".dual-ped-lock");
      this._inlineSustainBtn = pedBtn;
      this._inlineSustainLock = pedLock;

      const emitSustain = () => {
        const down = this.sustainLocked || this.sustainMomentary;
        this.syncExternalSustain(down, this.sustainLocked);
        this.onSustainChange?.({ down, locked: this.sustainLocked });
      };

      pedBtn.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
      pedBtn.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
      pedBtn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._sustainPointerId = e.pointerId;
        this.sustainMomentary = true;
        emitSustain();
      });
      const releaseIfSustainPointer = (e) => {
        if (this._sustainPointerId === null || e.pointerId !== this._sustainPointerId) return;
        this._sustainPointerId = null;
        if (!this.sustainMomentary) return;
        this.sustainMomentary = false;
        emitSustain();
      };
      pedBtn.addEventListener("pointerup", (e) => {
        e.stopPropagation();
        releaseIfSustainPointer(e);
      });
      pedBtn.addEventListener("pointercancel", (e) => {
        e.stopPropagation();
        releaseIfSustainPointer(e);
      });
      this._releaseInlineSustainIfMatch = releaseIfSustainPointer;
      pedLock.addEventListener("pointerdown", (e) => e.stopPropagation());
      pedLock.addEventListener("click", (e) => {
        e.stopPropagation();
        this.sustainLocked = !this.sustainLocked;
        emitSustain();
      });

      lowerTrack.appendChild(pedalBay);
      lowerRow.appendChild(lowerTrack);
      root.append(upperRow, lowerRow);
    } else {
      const singleTrack = this._buildKeyRangeTrack(21, 108, WHITE_KEY_COUNT, 0);
      root.appendChild(singleTrack);
    }

    // 受 App 内手势锁按钮控制：开启时彻底屏蔽 Safari 多指缩放、三指编辑栏、双击放大与长按选区
    const blockIosGestures = (e) => {
      if (!this.gestureLockEnabled) return;
      if (e.target.closest?.(".dual-ped-lock")) return;
      e.preventDefault();
    };
    root.addEventListener("touchstart", blockIosGestures, { passive: false });
    root.addEventListener("touchmove", blockIosGestures, { passive: false });
    root.addEventListener("gesturestart", blockIosGestures, { passive: false });
    root.addEventListener("gesturechange", blockIosGestures, { passive: false });
    root.addEventListener("gestureend", blockIosGestures, { passive: false });
    root.addEventListener("selectstart", blockIosGestures);
    root.addEventListener("dblclick", blockIosGestures);
    root.addEventListener("contextmenu", (e) => e.preventDefault());

    root.addEventListener("pointerdown", (e) => this._handlePointerDown(e));

    this.trackEl = root;
    this.container.appendChild(root);
    this.refreshKeyboardHints();
  }

  _extractKeysFromPoint(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    const keyEl = el?.closest?.(".piano-key");
    if (!keyEl || !this.trackEl.contains(keyEl)) return [];
    const primaryMidi = Number(keyEl.dataset.midi);
    if (!Number.isFinite(primaryMidi)) return [];

    const hits = [{ midi: primaryMidi, el: keyEl }];
    if (!this.splitKeyEnabled) return hits;

    const track = keyEl.closest(".piano-track");
    if (!track) return hits;
    const trackRect = track.getBoundingClientRect();
    if (!trackRect.height) return hits;

    const relY = (clientY - trackRect.top) / trackRect.height;
    const isBlack = keyEl.classList.contains("piano-key--black");
    const rect = keyEl.getBoundingClientRect();

    // 情况 1：落在白键上 -> 判断是否按在相邻白键缝隙，或黑键边缘缝隙
    if (!isBlack) {
      const whiteW = rect.width;
      const distLeft = clientX - rect.left;
      const distRight = rect.right - clientX;

      // 1A. 黑键下方（relY > 0.61，拇指最常横按两白键区域）或天然无黑键的 E-F / B-C 缝隙
      const seamThreshold = Math.max(5, whiteW * 0.165);
      if (distLeft <= seamThreshold) {
        const prevWhite = this._findAdjacentWhite(primaryMidi, -1);
        const hasBlackBetween = prevWhite !== null && primaryMidi - prevWhite === 2;
        if (prevWhite !== null && (!hasBlackBetween || relY > 0.61)) {
          const prevEl = this.keyEls.get(prevWhite);
          if (prevEl && track.contains(prevEl)) hits.push({ midi: prevWhite, el: prevEl });
        } else if (hasBlackBetween && relY <= 0.61 && distLeft <= Math.max(4, whiteW * 0.10)) {
          const blackEl = this.keyEls.get(primaryMidi - 1);
          if (blackEl && track.contains(blackEl)) hits.push({ midi: primaryMidi - 1, el: blackEl });
        }
      } else if (distRight <= seamThreshold) {
        const nextWhite = this._findAdjacentWhite(primaryMidi, 1);
        const hasBlackBetween = nextWhite !== null && nextWhite - primaryMidi === 2;
        if (nextWhite !== null && (!hasBlackBetween || relY > 0.61)) {
          const nextEl = this.keyEls.get(nextWhite);
          if (nextEl && track.contains(nextEl)) hits.push({ midi: nextWhite, el: nextEl });
        } else if (hasBlackBetween && relY <= 0.61 && distRight <= Math.max(4, whiteW * 0.10)) {
          const blackEl = this.keyEls.get(primaryMidi + 1);
          if (blackEl && track.contains(blackEl)) hits.push({ midi: primaryMidi + 1, el: blackEl });
        }
      }
    } else {
      // 情况 2：落在黑键极边缘（压在黑键与相邻白键的缝上，如大拇指同时按 F#+G）
      const edgeThreshold = Math.max(3.5, rect.width * 0.16);
      const distLeft = clientX - rect.left;
      const distRight = rect.right - clientX;
      if (distLeft <= edgeThreshold) {
        const leftWhiteEl = this.keyEls.get(primaryMidi - 1);
        if (leftWhiteEl && track.contains(leftWhiteEl)) hits.push({ midi: primaryMidi - 1, el: leftWhiteEl });
      } else if (distRight <= edgeThreshold) {
        const rightWhiteEl = this.keyEls.get(primaryMidi + 1);
        if (rightWhiteEl && track.contains(rightWhiteEl)) hits.push({ midi: primaryMidi + 1, el: rightWhiteEl });
      }
    }

    return hits;
  }

  _findAdjacentWhite(midi, dir) {
    let m = midi + dir;
    while (m >= 21 && m <= 108) {
      if (!BLACK_PITCH_CLASSES.has(m % 12)) return m;
      m += dir;
    }
    return null;
  }

  _calcVelocity(keyEl, clientY) {
    if (!this.leverVelocityEnabled) return 0.68;
    const rect = keyEl.getBoundingClientRect();
    if (!rect.height) return 0.68;
    // 杠杆物理映射：顶部 0..30% 触发真实施坦威 pp 极弱，中部触发 mf，外沿底部触发 ff 强奏！
    const relY = Math.max(0.02, Math.min(1, (clientY - rect.top) / rect.height));
    return Math.max(0.16, Math.min(0.98, 0.16 + Math.pow(relY, 0.96) * 0.82));
  }

  _pressNote(midi, vel) {
    const prev = this.midiHoldCounts.get(midi) || 0;
    this.midiHoldCounts.set(midi, prev + 1);
    this.midi.triggerNoteOn(midi, vel, "touch");
  }

  _releaseNote(midi) {
    const prev = this.midiHoldCounts.get(midi) || 0;
    const next = Math.max(0, prev - 1);
    if (next === 0) {
      this.midiHoldCounts.delete(midi);
      this.midi.triggerNoteOff(midi, "touch");
    } else {
      this.midiHoldCounts.set(midi, next);
    }
  }

  _handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const hits = this._extractKeysFromPoint(e.clientX, e.clientY);
    if (hits.length === 0) return;
    e.preventDefault();
    const pressedSet = new Set();
    for (const hit of hits) {
      if (pressedSet.has(hit.midi)) continue;
      pressedSet.add(hit.midi);
      const vel = this._calcVelocity(hit.el, e.clientY);
      this._pressNote(hit.midi, vel);
    }
    this.activePointers.set(e.pointerId, pressedSet);
  }

  _handlePointerMove(e) {
    const activeSet = this.activePointers.get(e.pointerId);
    if (!activeSet || !this.glissandoEnabled) return;
    e.preventDefault();
    const hits = this._extractKeysFromPoint(e.clientX, e.clientY);
    if (hits.length === 0) return;

    const nextSet = new Set(hits.map((h) => h.midi));
    // 释放离开的音符，按压新滑入的音符，仍在指下的音符保持连贯不重击
    for (const oldMidi of activeSet) {
      if (!nextSet.has(oldMidi)) {
        this._releaseNote(oldMidi);
      }
    }
    for (const hit of hits) {
      if (!activeSet.has(hit.midi)) {
        const vel = this._calcVelocity(hit.el, e.clientY);
        this._pressNote(hit.midi, vel);
      }
    }
    this.activePointers.set(e.pointerId, nextSet);
  }

  _handlePointerEnd(pointerId) {
    const activeSet = this.activePointers.get(pointerId);
    if (!activeSet) return;
    this.activePointers.delete(pointerId);
    for (const midi of activeSet) {
      this._releaseNote(midi);
    }
  }

  _bindGlobalPointerLifecycle() {
    window.addEventListener("pointermove", (e) => this._handlePointerMove(e), { passive: false });
    const end = (e) => {
      this._handlePointerEnd(e.pointerId);
      this._releaseInlineSustainIfMatch?.(e);
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", () => {
      for (const pid of Array.from(this.activePointers.keys())) {
        this._handlePointerEnd(pid);
      }
      if (this._sustainPointerId !== null) {
        const prevId = this._sustainPointerId;
        this._releaseInlineSustainIfMatch?.({ pointerId: prevId });
      }
    });
  }

  /* ---------------- 88 键极简全景导览条（Minimap Scrubber） ---------------- */
  _renderMinimap() {
    if (!this.minimapEl) return;
    this.minimapEl.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "minimap-keys";

    const whitePct = 100 / WHITE_KEY_COUNT;
    let wIdx = 0;
    for (let m = 21; m <= 108; m++) {
      const isBlack = BLACK_PITCH_CLASSES.has(m % 12);
      if (!isBlack) {
        if (m === 60) {
          const mark = document.createElement("span");
          mark.className = "minimap-c4";
          mark.style.left = `${wIdx * whitePct}%`;
          mark.style.width = `${whitePct}%`;
          bar.appendChild(mark);
        }
        wIdx += 1;
      } else {
        const bk = document.createElement("span");
        bk.className = "minimap-black";
        bk.style.left = `${wIdx * whitePct - whitePct * 0.3}%`;
        bk.style.width = `${whitePct * 0.6}%`;
        bar.appendChild(bk);
      }
    }

    const thumb = document.createElement("div");
    thumb.className = "minimap-viewport";
    bar.appendChild(thumb);
    this._minimapThumb = thumb;
    this.minimapEl.appendChild(bar);

    const scrollToFraction = (clientX, useOffset = false) => {
      const rect = bar.getBoundingClientRect();
      if (!rect.width || !this.scrollerEl) return;
      const trackW = this.container.offsetWidth;
      const viewW = this.scrollerEl.clientWidth;
      if (trackW <= viewW) return;

      if (useOffset) {
        const thumbLeft = clientX - rect.left - this._minimapDragOffset;
        const frac = thumbLeft / rect.width;
        this.scrollerEl.scrollLeft = Math.max(0, Math.min(trackW - viewW, frac * trackW));
      } else {
        const centerFrac = (clientX - rect.left) / rect.width;
        const target = centerFrac * trackW - viewW / 2;
        this.scrollerEl.scrollLeft = Math.max(0, Math.min(trackW - viewW, target));
      }
      this._updateMinimapViewport();
    };

    bar.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        bar.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this._minimapDragging = true;
      const thumbRect = thumb.getBoundingClientRect();
      if (e.clientX >= thumbRect.left && e.clientX <= thumbRect.right) {
        this._minimapDragOffset = e.clientX - thumbRect.left;
      } else {
        this._minimapDragOffset = thumbRect.width / 2;
        scrollToFraction(e.clientX, false);
      }
    });

    bar.addEventListener("pointermove", (e) => {
      if (!this._minimapDragging) return;
      e.preventDefault();
      scrollToFraction(e.clientX, true);
    });

    const stopDrag = () => {
      this._minimapDragging = false;
    };
    bar.addEventListener("pointerup", stopDrag);
    bar.addEventListener("pointercancel", stopDrag);
  }

  _bindScrollerSync() {
    if (!this.scrollerEl) return;
    this.scrollerEl.addEventListener("scroll", () => this._updateMinimapViewport(), { passive: true });
  }

  _updateMinimapViewport() {
    if (!this._minimapThumb || !this.scrollerEl) return;
    const trackW = this.container.offsetWidth;
    const viewW = this.scrollerEl.clientWidth;
    if (!trackW || !viewW) return;
    const leftPct = (this.scrollerEl.scrollLeft / trackW) * 100;
    const widthPct = Math.min(100, (viewW / trackW) * 100);
    this._minimapThumb.style.left = `${Math.max(0, Math.min(100 - widthPct, leftPct))}%`;
    this._minimapThumb.style.width = `${widthPct}%`;
  }

  _bindBridgeEvents() {
    this.midi.on("noteon", ({ midi, velocity }) => {
      const el = this.keyEls.get(midi);
      if (!el) return;
      const v = Math.max(0.16, Math.min(1, velocity));
      // 将力度（pp 0.16 .. ff 0.98）映射到琴键纵向光条位置（14% 顶部轻奏 -> 88% 外沿强奏）
      const norm = Math.max(0, Math.min(1, (v - 0.16) / 0.82));
      const yPct = (14 + norm * 74).toFixed(1);
      const barColor = v < 0.44 ? "#a8e6ff" : v > 0.78 ? "#ffe394" : "#ffffff";
      const glowColor =
        v < 0.44
          ? "rgba(123, 207, 255, 0.9)"
          : v > 0.78
            ? "rgba(255, 205, 96, 0.95)"
            : "rgba(255, 250, 238, 0.88)";

      el.classList.add("is-active");
      el.style.setProperty("--vel", v.toFixed(2));
      el.style.setProperty("--vel-y", `${yPct}%`);
      el.style.setProperty("--vel-bar-color", barColor);
      el.style.setProperty("--vel-glow", glowColor);
    });

    this.midi.on("noteoff", ({ midi }) => {
      const el = this.keyEls.get(midi);
      if (!el) return;
      el.classList.remove("is-active");
    });

    this.midi.on("status", () => {
      this.refreshKeyboardHints();
    });
  }

  setShowKeyHints(flag) {
    this.showKeyHints = Boolean(flag);
    this.refreshKeyboardHints();
  }

  refreshKeyboardHints() {
    const map = this.showKeyHints ? this.midi.getKeyboardMapByMidi() : new Map();
    for (const [midi, el] of this.keyEls.entries()) {
      const hint = el.querySelector(".piano-key__hint");
      if (hint) {
        hint.textContent = map.get(midi) || "";
      }
    }
  }

  flashFeedback(midi, state) {
    const el = this.keyEls.get(midi);
    if (!el) return;
    const cls = state === "correct" ? "is-correct" : state === "wrong" ? "is-wrong" : "is-target";
    el.classList.remove("is-correct", "is-wrong", "is-target");
    el.classList.add(cls);
    window.setTimeout(() => {
      el.classList.remove(cls);
    }, state === "target" ? 1300 : 420);
  }

  centerOnMidi(midi, smooth = true) {
    if (this.viewMode === "dual88") return;
    const scroller = this.scrollerEl;
    if (!scroller) return;
    const el = this.keyEls.get(midi);
    if (!el) return;
    const targetLeft = el.offsetLeft - scroller.clientWidth / 2 + el.offsetWidth / 2;
    scroller.scrollTo({
      left: Math.max(0, Math.min(this.container.offsetWidth - scroller.clientWidth, targetLeft)),
      behavior: smooth ? "smooth" : "auto",
    });
    window.setTimeout(() => this._updateMinimapViewport(), smooth ? 260 : 30);
  }

  centerMiddleC(smooth = true) {
    this.centerOnMidi(60, smooth);
  }
}
