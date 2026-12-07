/**
 * Jellyfish Studio · 等比例黄金长宽比 88 键施坦威交互键盘（A0=21 ~ C8=108）
 * - 严格锁定白键高宽比（ASPECT = 5.0），缩放时高度与宽度完全同步等比放大，杜绝“面条琴键”
 * - 横屏最高可平滑放大至屏幕约 50% 高度，在 12.9" iPad Pro 上逼近真琴键距
 * - 还原真琴黑键非对称物理偏移（C#/D# 与 F#/G#/A#）
 * - 原生 PointerId 多指独立追踪（10 指和弦无丢音）+ 可选滑奏 + 杠杆 Y 轴力度模拟
 * - 独立 88 键极简缩略导览条（Minimap Scrubber），弹琴与切换音区物理分离、零误触
 */

import { midiToNoteName } from "./audio-engine.js";

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

// 真钢琴黑键相对相邻白键缝隙的微偏移（按白键宽的比例）
const BLACK_KEY_OFFSETS = {
  1: -0.075, // C# 略偏左
  3: 0.075,  // D# 略偏右
  6: -0.095, // F# 略偏左
  8: 0.0,    // G# 居中
  10: 0.095, // A# 略偏右
};

// 锁定白键高宽比（白键高 / 白键宽 = 4.85，兼顾真琴修长美感与 iPad 触控落指稳健度）
const WHITE_KEY_ASPECT = 4.85;
const WHITE_KEY_COUNT = 52;
const MIN_KEY_HEIGHT = 114;
const ZOOM_STORAGE_KEY = "jellyfish_keyboard_zoom_v1";

export class PianoKeyboardView {
  constructor(container, midiBridge, options = {}) {
    this.container = container;
    this.midi = midiBridge;
    this.minimapEl = options.minimapEl || null;
    this.onHeightChange = options.onHeightChange || null;

    this.keyEls = new Map(); // midi -> HTMLElement
    this.activePointers = new Map(); // pointerId -> { midi, el }
    this.midiHoldCounts = new Map(); // midi -> active touch count

    this.showKeyHints = false;
    this.glissandoEnabled = true;
    this.leverVelocityEnabled = true;

    // 缩放比例 0..1（0 = 紧凑 114px，1 = 横屏半屏约 50% 视口高度）
    this.zoomRatio = this._loadSavedZoom();
    this.currentHeight = 148;
    this.whiteKeyWidth = this.currentHeight / WHITE_KEY_ASPECT;

    this.scrollerEl = this.container.parentElement;
    this._minimapThumb = null;
    this._minimapDragging = false;
    this._minimapDragOffset = 0;

    this.render();
    this._renderMinimap();
    this._bindBridgeEvents();
    this._bindGlobalPointerLifecycle();
    this._bindScrollerSync();

    // 初始应用尺寸
    this.applyZoom(this.zoomRatio, { preserveCenter: false, save: false });
    window.addEventListener("resize", () => {
      this.applyZoom(this.zoomRatio, { preserveCenter: true, save: false });
    });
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
    // 横屏 iPad / 大屏默认展开到舒适的大尺寸（约 68% 缩放，随时可一键拉满半屏）
    const isLandscape = window.innerWidth > window.innerHeight && window.innerWidth >= 820;
    return isLandscape ? 0.68 : 0.25;
  }

  getMaxKeyHeight() {
    const vh = window.innerHeight || 800;
    const isLandscape = window.innerWidth >= window.innerHeight;
    // 横屏最大约占屏幕一半（减去极窄导览条后琴键区可达 ~46-50% 屏高），竖屏先保守控制在 34%
    const maxRatio = isLandscape ? 0.48 : 0.34;
    return Math.max(210, Math.min(460, Math.round(vh * maxRatio)));
  }

  /**
   * 等比例缩放键盘（0..1），严格锁定长宽比并以当前视口中心音高为锚点
   */
  applyZoom(ratio, { preserveCenter = true, save = true } = {}) {
    const clamped = Math.max(0, Math.min(1, Number(ratio)));
    const scroller = this.scrollerEl;

    // 缩放前记录当前视口中心对应的归一化轨道位置（0..1）
    let centerFraction = 0.5;
    if (preserveCenter && scroller && this.container.offsetWidth > 0) {
      const oldCenter = scroller.scrollLeft + scroller.clientWidth / 2;
      centerFraction = Math.max(0, Math.min(1, oldCenter / this.container.offsetWidth));
    }

    this.zoomRatio = clamped;
    const maxH = this.getMaxKeyHeight();
    const keyHeight = Math.round(MIN_KEY_HEIGHT + (maxH - MIN_KEY_HEIGHT) * clamped);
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
        localStorage.setItem(ZOOM_STORAGE_KEY, clamped.toFixed(3));
      } catch {
        // ignore
      }
    }

    this._updateMinimapViewport();
    if (typeof this.onHeightChange === "function") {
      this.onHeightChange({
        ratio: clamped,
        height: keyHeight,
        whiteWidth: whiteW,
        visibleWhiteKeys: scroller ? scroller.clientWidth / whiteW : 16,
      });
    }
  }

  setGlissando(flag) {
    this.glissandoEnabled = Boolean(flag);
  }

  setLeverVelocity(flag) {
    this.leverVelocityEnabled = Boolean(flag);
  }

  render() {
    this.container.innerHTML = "";
    const track = document.createElement("div");
    track.className = "piano-track";

    const whiteMidis = [];
    for (let m = 21; m <= 108; m++) {
      if (!BLACK_PITCH_CLASSES.has(m % 12)) {
        whiteMidis.push(m);
      }
    }
    const whiteCount = whiteMidis.length;
    const whiteIndexByMidi = new Map(whiteMidis.map((m, idx) => [m, idx]));
    const whitePct = 100 / whiteCount;

    // 绘制 52 个白键
    for (const m of whiteMidis) {
      const idx = whiteIndexByMidi.get(m);
      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--white";
      key.dataset.midi = String(m);
      key.style.left = `${idx * whitePct}%`;
      key.style.width = `${whitePct}%`;

      const noteName = midiToNoteName(m);
      key.setAttribute("aria-label", noteName);

      if (m === 21) {
        key.dataset.special = "page-turn";
        key.title = "A0（最低音：阅读 PDF 时轻按可翻页）";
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

    // 绘制 36 个黑键（含真琴非对称偏移）
    const blackPct = whitePct * 0.60;
    for (let m = 21; m <= 108; m++) {
      const pc = m % 12;
      if (!BLACK_PITCH_CLASSES.has(pc)) continue;
      const prevWhiteIdx = whiteIndexByMidi.get(m - 1);
      if (prevWhiteIdx === undefined) continue;

      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--black";
      key.dataset.midi = String(m);
      const offsetRatio = BLACK_KEY_OFFSETS[pc] || 0;
      const seamCenter = (prevWhiteIdx + 1) * whitePct;
      key.style.left = `${seamCenter - blackPct / 2 + offsetRatio * whitePct}%`;
      key.style.width = `${blackPct}%`;
      key.setAttribute("aria-label", midiToNoteName(m));

      const hintEl = document.createElement("span");
      hintEl.className = "piano-key__hint";
      key.appendChild(hintEl);

      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    // 统一在轨道层处理多指 PointerEvent，性能极佳且支持 10 指并发 + 滑奏
    track.addEventListener("pointerdown", (e) => this._handlePointerDown(e));
    track.addEventListener("pointermove", (e) => this._handlePointerMove(e));
    track.addEventListener("contextmenu", (e) => e.preventDefault());

    this.trackEl = track;
    this.container.appendChild(track);
    this.refreshKeyboardHints();
  }

  _extractKeyFromPoint(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    const keyEl = el?.closest?.(".piano-key");
    if (!keyEl || !this.trackEl.contains(keyEl)) return null;
    const midi = Number(keyEl.dataset.midi);
    return Number.isFinite(midi) ? { midi, el: keyEl } : null;
  }

  _calcVelocity(keyEl, clientY) {
    if (!this.leverVelocityEnabled) return 0.78;
    const rect = keyEl.getBoundingClientRect();
    if (!rect.height) return 0.78;
    // 杠杆物理模拟：越靠近琴键外沿（底部）力度越饱满，越靠近根部（顶部）越轻柔细腻
    const relY = Math.max(0.05, Math.min(1, (clientY - rect.top) / rect.height));
    return Math.max(0.22, Math.min(0.98, 0.24 + Math.pow(relY, 0.92) * 0.74));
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
    const hit = this._extractKeyFromPoint(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault();
    try {
      this.trackEl.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const vel = this._calcVelocity(hit.el, e.clientY);
    this.activePointers.set(e.pointerId, hit);
    this._pressNote(hit.midi, vel);
  }

  _handlePointerMove(e) {
    const active = this.activePointers.get(e.pointerId);
    if (!active || !this.glissandoEnabled) return;
    e.preventDefault();
    const hit = this._extractKeyFromPoint(e.clientX, e.clientY);
    if (!hit || hit.midi === active.midi) return;
    this._releaseNote(active.midi);
    const vel = this._calcVelocity(hit.el, e.clientY);
    this.activePointers.set(e.pointerId, hit);
    this._pressNote(hit.midi, vel);
  }

  _handlePointerEnd(pointerId) {
    const active = this.activePointers.get(pointerId);
    if (!active) return;
    this.activePointers.delete(pointerId);
    this._releaseNote(active.midi);
  }

  _bindGlobalPointerLifecycle() {
    const end = (e) => this._handlePointerEnd(e.pointerId);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("blur", () => {
      for (const pid of Array.from(this.activePointers.keys())) {
        this._handlePointerEnd(pid);
      }
    });
  }

  /* ---------------- 88 键极简全景导览条（Minimap Scrubber） ---------------- */
  _renderMinimap() {
    if (!this.minimapEl) return;
    this.minimapEl.innerHTML = "";
    const bar = document.createElement("div");
    bar.className = "minimap-keys";

    // 绘制极简 88 键缩略纹理（纯白/黑竖线，轻量高清）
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
    this.scrollerEl.addEventListener(
      "scroll",
      () => this._updateMinimapViewport(),
      { passive: true }
    );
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
      el.classList.add("is-active");
      el.style.setProperty("--vel", String(Math.max(0.25, Math.min(1, velocity)).toFixed(2)));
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
