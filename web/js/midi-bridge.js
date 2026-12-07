/**
 * Web MIDI API（Roland FP-30X 零驱动直连）+ 电脑键盘双排映射 + 虚拟 MIDI 真人示范引擎
 */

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

// 内置古典示范片段（含左右手与踏板标记，供离线模拟模式试听与联动演示）
export const DEMO_PERFORMANCES = {
  czerny849_1: {
    name: "车尔尼 Op.849 No.1（示范节选）",
    bpm: 108,
    events: [
      // [beat, midi, durationBeats, velocity]
      [0, 48, 1.9, 0.56], [0, 52, 1.9, 0.52], [0, 55, 1.9, 0.54],
      [0, 60, 0.24, 0.72], [0.25, 62, 0.24, 0.66], [0.5, 64, 0.24, 0.7], [0.75, 65, 0.24, 0.68],
      [1.0, 67, 0.24, 0.76], [1.25, 65, 0.24, 0.67], [1.5, 64, 0.24, 0.68], [1.75, 62, 0.24, 0.65],

      [2, 47, 1.9, 0.54], [2, 50, 1.9, 0.50], [2, 55, 1.9, 0.52],
      [2.0, 60, 0.24, 0.7], [2.25, 62, 0.24, 0.66], [2.5, 64, 0.24, 0.72], [2.75, 65, 0.24, 0.70],
      [3.0, 67, 0.24, 0.78], [3.25, 69, 0.24, 0.76], [3.5, 71, 0.24, 0.80], [3.75, 72, 0.24, 0.84],

      [4, 48, 1.9, 0.58], [4, 52, 1.9, 0.52], [4, 55, 1.9, 0.54],
      [4.0, 74, 0.24, 0.82], [4.25, 72, 0.24, 0.75], [4.5, 71, 0.24, 0.73], [4.75, 69, 0.24, 0.70],
      [5.0, 67, 0.24, 0.74], [5.25, 65, 0.24, 0.68], [5.5, 64, 0.24, 0.66], [5.75, 62, 0.24, 0.64],

      [6, 48, 2.0, 0.60], [6, 55, 2.0, 0.55], [6, 60, 2.0, 0.74], [6, 64, 2.0, 0.76],
    ],
  },
  bach_bwv939: {
    name: "巴赫 C 大调小前奏曲 BWV 939（示范节选）",
    bpm: 88,
    events: [
      [0, 48, 0.9, 0.60], [0, 60, 0.45, 0.70], [0.5, 64, 0.45, 0.68],
      [1, 52, 0.9, 0.58], [1, 67, 0.45, 0.74], [1.5, 72, 0.45, 0.78],
      [2, 55, 0.9, 0.60], [2, 71, 0.45, 0.72], [2.5, 69, 0.45, 0.70],
      [3, 53, 0.9, 0.58], [3, 67, 0.45, 0.72], [3.5, 65, 0.45, 0.68],

      [4, 52, 0.9, 0.60], [4, 64, 0.45, 0.72], [4.5, 67, 0.45, 0.74],
      [5, 50, 0.9, 0.58], [5, 65, 0.45, 0.70], [5.5, 62, 0.45, 0.68],
      [6, 43, 1.8, 0.62], [6, 64, 0.45, 0.72], [6.5, 62, 0.45, 0.66], [7.0, 60, 1.5, 0.74], [7.0, 48, 1.5, 0.64],
    ],
  },
  satie_gymnopedie: {
    name: "萨蒂《吉姆诺佩蒂 No.1》（柔和示范）",
    bpm: 74,
    events: [
      [0, 43, 2.7, 0.44], [1, 54, 1.7, 0.40], [1, 59, 1.7, 0.42], [1, 62, 1.7, 0.44],
      [3, 38, 2.7, 0.44], [4, 54, 1.7, 0.38], [4, 57, 1.7, 0.40], [4, 61, 1.7, 0.42],
      [6, 43, 2.7, 0.45], [7, 54, 1.7, 0.40], [7, 59, 1.7, 0.42], [7, 62, 1.7, 0.44],
      [7, 66, 0.95, 0.64], [8, 69, 0.95, 0.68],
      [9, 38, 2.7, 0.44], [9, 67, 0.95, 0.62], [10, 66, 0.95, 0.60], [11, 61, 0.95, 0.58],
      [10, 54, 1.7, 0.38], [10, 57, 1.7, 0.40],
      [12, 43, 2.8, 0.45], [12, 59, 2.6, 0.58], [13, 54, 1.8, 0.38], [13, 62, 1.8, 0.44],
    ],
  },
};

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

    // 虚拟示范定时器
    this.demoTimers = [];
    this.demoPlayingKey = null;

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
   * 播放内置模拟 MIDI 示范演奏（加入轻微真人力度与时间微扰）
   */
  playDemo(demoKey) {
    this.stopDemo();
    const demo = DEMO_PERFORMANCES[demoKey];
    if (!demo) return;

    this.demoPlayingKey = demoKey;
    this._emit("demoState", { playing: true, key: demoKey, name: demo.name });

    const msPerBeat = 60000 / demo.bpm;
    let maxEndMs = 0;

    for (const [beat, midi, durBeats, baseVel] of demo.events) {
      // 真人演奏微波动（±12ms 节奏微扰，±0.05 力度波动）
      const jitterMs = (Math.random() - 0.5) * 22;
      const startMs = Math.max(0, beat * msPerBeat + jitterMs);
      const endMs = startMs + durBeats * msPerBeat;
      maxEndMs = Math.max(maxEndMs, endMs);

      const vel = Math.max(0.25, Math.min(0.96, baseVel + (Math.random() - 0.5) * 0.1));

      const tOn = window.setTimeout(() => {
        this.triggerNoteOn(midi, vel, "demo");
      }, startMs);

      const tOff = window.setTimeout(() => {
        this.triggerNoteOff(midi, "demo");
      }, endMs);

      this.demoTimers.push(tOn, tOff);
    }

    const tDone = window.setTimeout(() => {
      this.stopDemo();
    }, maxEndMs + 220);
    this.demoTimers.push(tDone);
  }

  stopDemo() {
    for (const id of this.demoTimers) {
      clearTimeout(id);
    }
    this.demoTimers = [];
    if (this.demoPlayingKey) {
      this.demoPlayingKey = null;
      this._emit("demoState", { playing: false, key: null, name: "" });
    }
  }
}
