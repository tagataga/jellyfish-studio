/**
 * Web MIDI API（Roland FP-30X 零驱动直连）+ 电脑键盘双排映射 + 虚拟 MIDI 真人示范引擎
 */

import { DEMO_PERFORMANCES, parseMidiArrayBuffer } from "./demo-repertoire.js";
export { DEMO_PERFORMANCES };

// 电脑键盘双排映射（相对偏移 0 时：上排 C4..E5，下排 C3..E4）
export const KEYBOARD_BINDINGS = [
  // 下排低音区（默认 C3=48 起）
  { code: "KeyZ", label: "Z", offset: 0, row: "lower" },
  { code: "KeyS", label: "S", offset: 1, row: "lower" },
  { code: "KeyX", label: "X", offset: 2, row: "lower" },
  { code: "KeyD", label: "D", offset: 3, row: "lower" },
  { code: "KeyC", label: "C", offset: 4, row: "lower" },
  { code: "KeyV", label: "V", offset: 5, row: "lower" },
  { code: "KeyG", label: "G", offset: 6, row: "lower" },
  { code: "KeyB", label: "B", offset: 7, row: "lower" },
  { code: "KeyH", label: "H", offset: 8, row: "lower" },
  { code: "KeyN", label: "N", offset: 9, row: "lower" },
  { code: "KeyJ", label: "J", offset: 10, row: "lower" },
  { code: "KeyM", label: "M", offset: 11, row: "lower" },
  { code: "Comma", label: ",", offset: 12, row: "lower" },
  { code: "KeyL", label: "L", offset: 13, row: "lower" },
  { code: "Period", label: ".", offset: 14, row: "lower" },
  { code: "Semicolon", label: ";", offset: 15, row: "lower" },
  { code: "Slash", label: "/", offset: 16, row: "lower" },

  // 上排高音区（默认 C4=60 起）
  { code: "KeyQ", label: "Q", offset: 12, row: "upper" },
  { code: "Digit2", label: "2", offset: 13, row: "upper" },
  { code: "KeyW", label: "W", offset: 14, row: "upper" },
  { code: "Digit3", label: "3", offset: 15, row: "upper" },
  { code: "KeyE", label: "E", offset: 16, row: "upper" },
  { code: "KeyR", label: "R", offset: 17, row: "upper" },
  { code: "Digit5", label: "5", offset: 18, row: "upper" },
  { code: "KeyT", label: "T", offset: 19, row: "upper" },
  { code: "Digit6", label: "6", offset: 20, row: "upper" },
  { code: "KeyY", label: "Y", offset: 21, row: "upper" },
  { code: "Digit7", label: "7", offset: 22, row: "upper" },
  { code: "KeyU", label: "U", offset: 23, row: "upper" },
  { code: "KeyI", label: "I", offset: 24, row: "upper" },
  { code: "Digit9", label: "9", offset: 25, row: "upper" },
  { code: "KeyO", label: "O", offset: 26, row: "upper" },
  { code: "Digit0", label: "0", offset: 27, row: "upper" },
  { code: "KeyP", label: "P", offset: 28, row: "upper" },
];

export class MidiBridge {
  constructor(audioEngine) {
    this.audio = audioEngine;
    this.midiAccess = null;
    this.connectedDevices = [];
    this.octaveOffset = 0; // -2 .. +2
    this.keyboardEnabled = true;

    this.pressedKeyCodes = new Map(); // code -> midi
    this.listeners = {
      noteon: new Set(),
      noteoff: new Set(),
      pedal: new Set(),
      status: new Set(),
      demoState: new Set(),
    };

    // 虚拟示范与 MIDI 前瞻调度器状态
    this.demoTimers = [];
    this.demoPlayingKey = null;
    this.demoActiveMidis = new Set();
    this._demoCache = new Map(); // demoKey -> parsedMidi
    this._schedulerInterval = null;
    this._schedulerGen = 0;

    this._bindKeyboard();
  }

  on(event, handler) {
    if (this.listeners[event]) this.listeners[event].add(handler);
    return () => this.listeners[event]?.delete(handler);
  }

  _emit(event, payload) {
    this.listeners[event]?.forEach((fn) => {
      try {
        fn(payload);
      } catch (err) {
        console.error(err);
      }
    });
  }

  async initWebMidi() {
    if (!navigator.requestMIDIAccess) {
      this._emitStatus("当前浏览器不支持 Web MIDI，已自动启用无琴模拟模式");
      return false;
    }
    try {
      this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      this._refreshMidiInputs();
      this.midiAccess.onstatechange = () => this._refreshMidiInputs();
      return true;
    } catch {
      this._emitStatus("未授予 MIDI 权限，当前为无琴模拟模式");
      return false;
    }
  }

  _refreshMidiInputs() {
    if (!this.midiAccess) return;
    const names = [];
    for (const input of this.midiAccess.inputs.values()) {
      if (input.state === "connected") {
        names.push(input.name || "USB MIDI 键盘");
        input.onmidimessage = (ev) => this._handleMidiMessage(ev, input.name || "MIDI");
      }
    }
    this.connectedDevices = names;
    if (names.length > 0) {
      this._emitStatus(`已直连电钢：${names[0]}`);
    } else {
      this._emitStatus("未检测到真琴，已开启无琴模拟模式");
    }
  }

  _emitStatus(message) {
    this._emit("status", {
      connected: this.connectedDevices.length > 0,
      devices: [...this.connectedDevices],
      message,
    });
  }

  _handleMidiMessage(event, deviceName) {
    const [status, data1, data2 = 0] = event.data;
    const command = status & 0xf0;

    if (command === 0x90 && data2 > 0) {
      this.triggerNoteOn(data1, data2 / 127, "midi", deviceName);
    } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
      this.triggerNoteOff(data1, "midi");
    } else if (command === 0xb0 && data1 === 64) {
      const down = data2 >= 64;
      this.audio.setSustain(down);
      this._emit("pedal", { down, value: data2, source: "midi" });
    }
  }

  triggerNoteOn(midi, velocity = 0.76, source = "virtual", meta = "") {
    if (midi < 21 || midi > 108) return;
    this.audio.noteOn(midi, velocity);
    this._emit("noteon", { midi, velocity, source, meta, time: performance.now() });
  }

  triggerNoteOff(midi, source = "virtual") {
    if (midi < 21 || midi > 108) return;
    this.audio.noteOff(midi);
    this._emit("noteoff", { midi, source, time: performance.now() });
  }

  triggerPedal(down, source = "touch") {
    const next = Boolean(down);
    this.audio.setSustain(next);
    this._emit("pedal", { down: next, value: next ? 127 : 0, source, time: performance.now() });
  }

  setOctaveOffset(offset) {
    this.octaveOffset = Math.max(-2, Math.min(2, Number(offset) || 0));
    this._emitStatus(
      this.connectedDevices.length > 0
        ? `已直连电钢：${this.connectedDevices[0]}`
        : `无琴模拟模式（键盘基准 C${3 + this.octaveOffset} / C${4 + this.octaveOffset}）`
    );
  }

  getKeyboardMapByMidi() {
    const base = 48 + this.octaveOffset * 12;
    const map = new Map();
    for (const b of KEYBOARD_BINDINGS) {
      const midi = base + b.offset;
      if (midi >= 21 && midi <= 108 && !map.has(midi)) {
        map.set(midi, b.label);
      }
    }
    return map;
  }

  _isTypingInInput(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  _bindKeyboard() {
    const codeMap = new Map(KEYBOARD_BINDINGS.map((b) => [b.code, b]));

    window.addEventListener("keydown", (e) => {
      if (!this.keyboardEnabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (this._isTypingInInput(e.target)) return;

      if (e.code === "BracketLeft") {
        this.setOctaveOffset(this.octaveOffset - 1);
        return;
      }
      if (e.code === "BracketRight") {
        this.setOctaveOffset(this.octaveOffset + 1);
        return;
      }
      if (e.code === "Space") {
        if (!e.repeat) {
          e.preventDefault();
          this.audio.setSustain(true);
          this._emit("pedal", { down: true, value: 127, source: "keyboard" });
        }
        return;
      }

      const binding = codeMap.get(e.code);
      if (!binding || e.repeat) return;

      const midi = 48 + this.octaveOffset * 12 + binding.offset;
      if (midi < 21 || midi > 108) return;
      e.preventDefault();
      this.pressedKeyCodes.set(e.code, midi);
      // 模拟微弱人力度浮动，让电脑键盘听感更自然
      const humanVel = 0.72 + (Math.random() - 0.5) * 0.14;
      this.triggerNoteOn(midi, humanVel, "keyboard");
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") {
        this.audio.setSustain(false);
        this._emit("pedal", { down: false, value: 0, source: "keyboard" });
        return;
      }
      const midi = this.pressedKeyCodes.get(e.code);
      if (midi !== undefined) {
        this.pressedKeyCodes.delete(e.code);
        this.triggerNoteOff(midi, "keyboard");
      }
    });

    window.addEventListener("blur", () => {
      for (const midi of this.pressedKeyCodes.values()) {
        this.triggerNoteOff(midi, "keyboard");
      }
      this.pressedKeyCodes.clear();
      this.audio.setSustain(false);
    });
  }

  /**
   * 播放公开真人演奏级标准 MIDI 示范曲（带内存缓存 + 轻量前瞻调度器，万级音符零卡顿）
   */
  async playDemo(demoKey) {
    this.stopDemo();
    const demo = DEMO_PERFORMANCES[demoKey];
    if (!demo || !demo.midiUrl) return;

    const gen = ++this._schedulerGen;
    this.demoPlayingKey = demoKey;
    this._emit("demoState", { playing: true, key: demoKey, name: demo.name });

    try {
      let parsed = this._demoCache.get(demoKey);
      if (!parsed) {
        const res = await fetch(demo.midiUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        parsed = parseMidiArrayBuffer(buf);
        this._demoCache.set(demoKey, parsed);
      }
      if (gen !== this._schedulerGen || this.demoPlayingKey !== demoKey) return;
      this._startLookaheadPlayback(parsed, demoKey, demo.name, gen);
    } catch (err) {
      console.error("Failed to load demo MIDI:", err);
      if (gen === this._schedulerGen) this.stopDemo();
    }
  }

  /**
   * 直接用三层施坦威自动演奏用户载入的任意标准 .mid 文件
   */
  playParsedMidi(parsed, name = "本地 MIDI") {
    this.stopDemo();
    if (!parsed || !Array.isArray(parsed.events) || parsed.events.length === 0) return;
    const gen = ++this._schedulerGen;
    this.demoPlayingKey = "__custom_midi__";
    this._emit("demoState", { playing: true, key: "__custom_midi__", name });
    this._startLookaheadPlayback(parsed, "__custom_midi__", name, gen);
  }

  _startLookaheadPlayback(parsed, key, name, gen) {
    const events = parsed.events || [];
    if (events.length === 0) {
      this.stopDemo();
      return;
    }
    this.demoActiveMidis = new Set();
    const startWall = performance.now() + 60;
    let cursor = 0;

    const tick = () => {
      if (gen !== this._schedulerGen || this.demoPlayingKey !== key) return;
      const now = performance.now();
      const horizon = now - startWall + 55; // 前瞻 55ms

      while (cursor < events.length && events[cursor].ms <= horizon) {
        const ev = events[cursor++];
        const waitMs = Math.max(0, Math.round(startWall + ev.ms - now));
        const tid = window.setTimeout(() => {
          if (gen !== this._schedulerGen || this.demoPlayingKey !== key) return;
          if (ev.type === "noteon") {
            this.demoActiveMidis.add(ev.midi);
            this.triggerNoteOn(ev.midi, Math.max(0.16, Math.min(0.98, ev.velocity ?? 0.68)), "demo");
          } else if (ev.type === "noteoff") {
            this.demoActiveMidis.delete(ev.midi);
            this.triggerNoteOff(ev.midi, "demo");
          } else if (ev.type === "pedal") {
            this.triggerPedal(Boolean(ev.down), "demo");
          }
        }, waitMs);
        this.demoTimers.push(tid);
      }

      // 防止已完成定时器数组无限增长
      if (this.demoTimers.length > 400) {
        this.demoTimers = this.demoTimers.slice(-150);
      }

      if (cursor >= events.length) {
        window.clearInterval(this._schedulerInterval);
        this._schedulerInterval = null;
        const endTid = window.setTimeout(() => {
          if (gen === this._schedulerGen && this.demoPlayingKey === key) {
            this.stopDemo();
          }
        }, 900);
        this.demoTimers.push(endTid);
      }
    };

    tick();
    this._schedulerInterval = window.setInterval(tick, 24);
  }

  stopDemo() {
    this._schedulerGen += 1;
    if (this._schedulerInterval) {
      window.clearInterval(this._schedulerInterval);
      this._schedulerInterval = null;
    }
    for (const id of this.demoTimers) {
      clearTimeout(id);
    }
    this.demoTimers = [];
    if (this.demoActiveMidis) {
      for (const m of this.demoActiveMidis) {
        this.triggerNoteOff(m, "demo");
      }
      this.demoActiveMidis.clear();
    }
    if (this.demoPlayingKey) {
      this.triggerPedal(false, "demo");
      this.demoPlayingKey = null;
      this._emit("demoState", { playing: false, key: null, name: "" });
    }
  }
}
