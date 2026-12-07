/**
 * 88 键可视化钢琴（A0=21 到 C8=108）
 * - 支持鼠标点击/滑奏、触摸演奏
 * - 实时响应 MIDI / 键盘高亮与力度反馈
 * - 支持 Quiz 正确答案/错误按键提示与电脑键位叠加标注
 */

import { midiToNoteName } from "./audio-engine.js";

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export class PianoKeyboardView {
  constructor(container, midiBridge) {
    this.container = container;
    this.midi = midiBridge;
    this.keyEls = new Map(); // midi -> HTMLElement
    this.mouseDownMidi = null;
    this.pointerActive = false;
    this.showKeyHints = true;
    this.render();
    this._bindBridgeEvents();
  }

  render() {
    this.container.innerHTML = "";
    const track = document.createElement("div");
    track.className = "piano-track";

    // 先计算白键总数与位置（A0..C8 共 52 个白键）
    const whiteMidis = [];
    for (let m = 21; m <= 108; m++) {
      if (!BLACK_PITCH_CLASSES.has(m % 12)) {
        whiteMidis.push(m);
      }
    }
    const whiteCount = whiteMidis.length;
    const whiteIndexByMidi = new Map(whiteMidis.map((m, idx) => [m, idx]));

    // 绘制白键
    for (const m of whiteMidis) {
      const idx = whiteIndexByMidi.get(m);
      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--white";
      key.dataset.midi = String(m);
      key.style.left = `${(idx / whiteCount) * 100}%`;
      key.style.width = `${100 / whiteCount}%`;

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
      this._bindKeyPointer(key, m);
      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    // 绘制黑键
    for (let m = 21; m <= 108; m++) {
      if (!BLACK_PITCH_CLASSES.has(m % 12)) continue;
      const prevWhiteIdx = whiteIndexByMidi.get(m - 1);
      if (prevWhiteIdx === undefined) continue;

      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano-key piano-key--black";
      key.dataset.midi = String(m);
      const whiteWidth = 100 / whiteCount;
      const blackWidth = whiteWidth * 0.64;
      key.style.left = `${(prevWhiteIdx + 1) * whiteWidth - blackWidth / 2}%`;
      key.style.width = `${blackWidth}%`;
      key.setAttribute("aria-label", midiToNoteName(m));

      const hintEl = document.createElement("span");
      hintEl.className = "piano-key__hint";
      key.appendChild(hintEl);

      this._bindKeyPointer(key, m);
      track.appendChild(key);
      this.keyEls.set(m, key);
    }

    this.container.appendChild(track);
    this.refreshKeyboardHints();

    window.addEventListener("pointerup", () => {
      this.pointerActive = false;
      if (this.mouseDownMidi !== null) {
        this.midi.triggerNoteOff(this.mouseDownMidi, "mouse");
        this.mouseDownMidi = null;
      }
    });
  }

  _bindKeyPointer(el, midi) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.pointerActive = true;
      this.mouseDownMidi = midi;
      const rect = el.getBoundingClientRect();
      // 点击靠键尾力度稍大，贴近真实触键感觉
      const relY = Math.max(0.2, Math.min(1, (e.clientY - rect.top) / rect.height));
      this.midi.triggerNoteOn(midi, 0.55 + relY * 0.35, "mouse");
    });

    el.addEventListener("pointerenter", () => {
      if (!this.pointerActive || this.mouseDownMidi === midi) return;
      if (this.mouseDownMidi !== null) {
        this.midi.triggerNoteOff(this.mouseDownMidi, "mouse");
      }
      this.mouseDownMidi = midi;
      this.midi.triggerNoteOn(midi, 0.72, "mouse");
    });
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

  centerMiddleC() {
    const scroller = this.container.parentElement;
    if (!scroller) return;
    const c4 = this.keyEls.get(60);
    if (!c4) return;
    const targetLeft = c4.offsetLeft - scroller.clientWidth / 2 + c4.offsetWidth / 2;
    scroller.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }
}
