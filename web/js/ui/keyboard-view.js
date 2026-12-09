/**
 * Jellyfish Studio · 双模态 88 键施坦威交互键盘（A0=21 ~ C8=108）
 * 模式 1（zoom）：单排严格等比例锁定（WHITE_KEY_ASPECT = 4.85），最高平滑放大至横屏 50% 高度，附带 88 键全景导览条
 * 模式 2（dual88）：上下两排全 88 键模式（上排 C4–C8 高音 29 白键 / 下排 A0–B3 低音 23 白键，两排白键严格等宽，
 *                 下排左侧内置一体成型花体 Ped. 延音踏板，零横向滚动、双手全音域直弹）
 * - 还原真琴黑键非对称物理偏移（C#/D# 与 F#/G#/A#）
 * - 10 指独立 PointerId 多点触控 + 杠杆 Y 轴力度 + 可选滑奏 + 防误触滚屏
 */

import {
  BLACK_W, BLACK_H, BLACK_KEY_OFFSETS, KeyboardGeometry, midiToNoteName, normYAtVelocity, PEDAL_ZONES, VELOCITY_TIERS,
} from "../core/keyboard-geometry.js";

const BLACK_PITCH_CLASSES = new Set(Object.keys(BLACK_KEY_OFFSETS).map(Number));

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
    this.controller = midiBridge.controller;

    this.keyEls = new Map(); // midi -> HTMLElement
    this.activePointers = new Map();
    this.pedalPointers = new Set();
    this.pedalOrigins = new Map();
    this.pedalTravel = 1;
    this.pointerVisuals = new Map();
    this.visualSources = new Map();
    this.geometry = new KeyboardGeometry();
    this.trackRanges = [];

    this.showKeyHints = false;
    this.glissandoEnabled = true;
    this.leverVelocityEnabled = true;
    this.gestureLockEnabled = true; // App 内一键开关：屏蔽 iPadOS Safari 多指误触手势
    this.splitKeyEnabled = true;    // 真琴物理：单指按在键缝上同时触发相邻两键（如拇指横按二度）

    this.viewMode = this._loadSavedMode(); // 'zoom' | 'dual88'
    this.zoomRatio = this._loadSavedZoom();
    this.currentHeight = 180;
    this.whiteKeyWidth = 38;

    this._inlineSustainBtn = null;
    this._inlineSustainLock = null;

    this.scrollerEl = this.container.parentElement;
    this._minimapThumb = null;
    this._minimapDragging = false;
    this._minimapDragOffset = 0;

    this.render();
    this._renderMinimap();
    this._bindBridgeEvents();
    new ResizeObserver(() => this._refreshGeometry()).observe(this.container);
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
    this.releaseAllPointers();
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
      this._refreshGeometry();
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
    this._refreshGeometry();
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

  syncExternalSustain(down, locked, depth = this.controller.depth) {
    this._inlineSustainBtn?.style.setProperty("--pedal-depth", depth);
    this._inlineSustainBtn?.classList.toggle("is-down", down);
    this._inlineSustainLock?.classList.toggle("is-active", locked);
  }

  _buildKeyRangeTrack(startMidi, endMidi, totalColumns, startColOffset = 0) {
    const track = document.createElement("div");
    track.className = "piano-track";
    this.trackRanges.push({ track, range: [startMidi, endMidi] });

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
      key.dataset.active = "0";
      if (m === 60) {
        key.classList.add("piano-key--middle-c");
      }

      this._decorateKey(key, m, m % 12 === 0 || m === 21 ? noteName : "");
      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    const blackPct = whitePct * BLACK_W;
    for (let m = startMidi; m <= endMidi; m++) {
      const pc = m % 12;
      if (!BLACK_PITCH_CLASSES.has(pc)) continue;
      const prevColIdx = whiteIndexByMidi.get(m - 1);
      if (prevColIdx === undefined) continue;

      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--black";
      key.dataset.active = "0";
      key.dataset.midi = String(m);
      const offsetRatio = BLACK_KEY_OFFSETS[pc] || 0;
      const seamCenter = (prevColIdx + 1) * whitePct;
      key.style.left = `${seamCenter - blackPct / 2 + offsetRatio * whitePct}%`;
      key.style.width = `${blackPct}%`;
      key.setAttribute("aria-label", midiToNoteName(m));

      this._decorateKey(key, m);

      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    return track;
  }

  render() {
    this.container.innerHTML = "";
    this.keyEls.clear();
    this.trackRanges = [];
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

      this.syncExternalSustain(this.controller.depth >= PEDAL_ZONES.damp, this.controller.pedalLocked);
      pedLock.addEventListener("click", (e) => {
        e.stopPropagation();
        this.controller.setPedal(Number(!this.controller.pedalLocked), "ui-lock");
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

    this.bindShellPointers(root);

    this.trackEl = root;
    this.container.appendChild(root);
    this.refreshKeyboardHints();
  }

  _decorateKey(key, midi, note = "") {
    key.tabIndex = -1;
    const cap = document.createElement("span");
    cap.className = "piano-key__cap";
    if (note) cap.dataset.note = note;
    key.appendChild(cap);
    const sources = this.visualSources.get(midi);
    if (sources?.size) {
      key.dataset.active = "1";
      key.dataset.src = this._keySource(sources);
    }
  }

  _refreshGeometry() {
    const trackRects = this.trackRanges.map(({ track, range }) => {
      const { left, top, width, height } = track.getBoundingClientRect();
      return { left, top, width, height, range };
    });
    this.geometry.updateViewport({ mode: this.viewMode, trackRects, scrollLeft: this.scrollerEl?.scrollLeft ?? 0 });
    const bounds = this.scrollerEl?.getBoundingClientRect();
    this.visibleX = bounds ? [bounds.left, bounds.right] : null;
    const pedal = this._inlineSustainBtn;
    this.pedalTravel = Math.max(1, pedal?.getBoundingClientRect().height ?? 0);
    this.trackRanges.forEach(({ track }, i) => {
      const { height } = trackRects[i];
      const blackHeight = height * BLACK_H;
      track.style.setProperty("--white-key-w", this.geometry.tracks[i].whiteWidth + "px");
      track.style.setProperty("--key-h", height + "px");
      track.style.setProperty("--black-h", blackHeight + "px");
      track.style.setProperty("--zone-mf-y", normYAtVelocity(VELOCITY_TIERS.ppMax));
      track.style.setProperty("--zone-ff-y", normYAtVelocity(VELOCITY_TIERS.ffMin));
      for (const key of track.querySelectorAll(".piano-key--black")) key.style.height = "var(--black-h)";
      for (const key of track.querySelectorAll(".piano-key--white")) key.style.height = "var(--key-h)";
    });
  }

  _keySource(sources) {
    const owners = [...sources];
    const isDemo = (source) => source === "demo" || source === "replay";
    const demo = owners.some(isDemo);
    return demo ? (owners.every(isDemo) ? "demo" : "mix") : "user";
  }

  bindShellPointers(root) {
    root.addEventListener("pointerdown", (e) => this._handlePointerDown(e));
    root.addEventListener("pointermove", (e) => this._handlePointerMove(e));
    const end = (e) => this._handlePointerEnd(e.pointerId);
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      root.addEventListener(type, end);
    }
  }

  _handlePointerDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (this._inlineSustainLock?.contains(e.target)) return;
    const id = e.pointerId;
    const source = `touch:${id}`;
    if (this.activePointers.has(id) || this.pedalPointers.has(id)) this._handlePointerEnd(id);
    const pedal = this._inlineSustainBtn?.contains(e.target);
    const hits = pedal ? [] : this._hits(e);
    if (!pedal && !hits.length) return;
    e.preventDefault();
    try {
      this.trackEl.setPointerCapture(id);
    } catch {
      // Synthetic pointer events have no active native pointer to capture.
    }
    if (pedal) {
      this.pedalPointers.add(id);
      this.pedalOrigins.set(id, e.clientY);
      this.controller.setPedal(1, source);
      return;
    }
    const held = new Map();
    this.activePointers.set(id, held);
    this._updatePointerNotes(held, hits, source, e.timeStamp);
  }

  _handlePointerMove(e) {
    const id = e.pointerId;
    const source = `touch:${id}`;
    if (this.pedalPointers.has(id)) {
      e.preventDefault();
      const depth = Math.min(1, Math.max(0, 1 + (e.clientY - this.pedalOrigins.get(id)) / this.pedalTravel));
      this.controller.setPedal(depth, source);
      return;
    }
    const held = this.activePointers.get(id);
    if (!held || !this.glissandoEnabled) return;
    e.preventDefault();
    this._updatePointerNotes(held, this._hits(e, held), source, e.timeStamp);
  }

  _updatePointerNotes(held, hits, source, time) {
    for (const midi of held.keys()) {
      if (hits.some((hit) => hit.midi === midi)) continue;
      held.delete(midi);
      this.controller.release(midi, source);
    }
    for (const hit of hits) {
      if (held.has(hit.midi)) continue;
      held.set(hit.midi, time);
      this.pointerVisuals.set(source + ":" + hit.midi, hit);
      this.controller.press(hit.midi, this.leverVelocityEnabled ? hit.vel : 0.68, source);
    }
  }

  _handlePointerEnd(pointerId) {
    const source = `touch:${pointerId}`;
    const held = this.activePointers.get(pointerId);
    this.activePointers.delete(pointerId);
    if (held) for (const midi of held.keys()) this.controller.release(midi, source);
    if (this.pedalPointers.delete(pointerId)) {
      this.pedalOrigins.delete(pointerId);
      this.controller.setPedal(0, source);
    }
    if (this.trackEl.hasPointerCapture(pointerId)) this.trackEl.releasePointerCapture(pointerId);
  }

  releaseAllPointers() {
    for (const id of this.activePointers.keys()) this._handlePointerEnd(id);
    for (const id of this.pedalPointers) this._handlePointerEnd(id);
  }

  _hits(e, previous) {
    if (this.visibleX && (e.clientX < this.visibleX[0] || e.clientX >= this.visibleX[1])) return [];
    const hits = this.geometry.hitTest(e.clientX, e.clientY, previous, e.timeStamp);
    return this.splitKeyEnabled ? hits : hits.slice(0, 1);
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
    this.scrollerEl.addEventListener("scroll", () => {
      this._updateMinimapViewport();
      this._refreshGeometry();
    }, { passive: true });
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
    this.controller.on("key:visual", ({ midi, velocity, layer, source, pressed, active }) => {
      const sources = this.visualSources.get(midi) ?? new Set();
      if (pressed) sources.add(source);
      else sources.delete(source);
      if (sources.size) this.visualSources.set(midi, sources);
      else this.visualSources.delete(midi);

      const el = this.keyEls.get(midi);
      if (!el) return;
      el.dataset.active = active ? "1" : "0";
      if (active) el.dataset.src = this._keySource(sources);
      else delete el.dataset.src;
      if (!pressed) return;
      const key = source + ":" + midi;
      const touch = this.pointerVisuals.get(key);
      this.pointerVisuals.delete(key);
      el.dataset.velTier = layer;
      el.style.setProperty("--hit-vel", velocity);
      el.style.setProperty("--hit-y", touch?.normY ?? normYAtVelocity(velocity));
    });

    this.controller.on("pedal:change", ({ down, locked, depth }) => this.syncExternalSustain(down, locked, depth));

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
      el.firstElementChild.textContent = map.get(midi) || "";
    }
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
