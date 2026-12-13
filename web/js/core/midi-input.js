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

export class MidiInput {
  constructor(controller) {
    this.controller = controller;
    this.midiAccess = null;
    this.connectedDevices = [];
    this.octaveOffset = 0; // -2 .. +2
    this.keyboardEnabled = true;

    this.pressedKeyCodes = new Map(); // code -> midi
    this.listeners = {
      status: new Set(),
    };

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
      this._emitStatus("当前浏览器不支持 Web MIDI", { code: "unsupported" });
      return false;
    }
    try {
      this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      this._refreshMidiInputs();
      this.midiAccess.onstatechange = ({ port }) => {
        if (port.type === "input" && port.state === "disconnected") {
          this.controller.releaseSource(`midi:${port.id}`);
        }
        this._refreshMidiInputs();
      };
      return true;
    } catch {
      this._emitStatus("未授予 MIDI 权限", { code: "denied" });
      return false;
    }
  }

  _refreshMidiInputs() {
    if (!this.midiAccess) return;
    const names = [];
    for (const input of this.midiAccess.inputs.values()) {
      if (input.state === "connected") {
        names.push(input.name || "USB MIDI 键盘");
        input.onmidimessage = (ev) => this._handleMidiMessage(ev, `midi:${input.id}`);
      }
    }
    this.connectedDevices = names;
    if (names.length > 0) {
      this._emitStatus(`MIDI 设备：${names[0]}`, { code: "connected", device: names[0] });
    } else {
      this._emitStatus("MIDI 未连接", { code: "disconnected" });
    }
  }

  _emitStatus(message, extra = {}) {
    this._emit("status", {
      connected: this.connectedDevices.length > 0,
      devices: [...this.connectedDevices],
      message,
      ...extra,
    });
  }

  _handleMidiMessage(event, source) {
    const [status, data1, data2 = 0] = event.data;
    const command = status & 0xf0;

    if (command === 0x90 && data2 > 0) {
      this.controller.press(data1, data2 / 127, source);
    } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
      this.controller.release(data1, source);
    } else if (command === 0xb0 && data1 === 64) {
      this.controller.setPedal(data2 / 127, source);
    }
  }

  setOctaveOffset(offset) {
    this.octaveOffset = Math.max(-2, Math.min(2, Number(offset) || 0));
    if (this.connectedDevices.length > 0) {
      this._emitStatus(`MIDI 设备：${this.connectedDevices[0]}`, { code: "connected", device: this.connectedDevices[0] });
    } else {
      const base = 3 + this.octaveOffset;
      this._emitStatus(`MIDI 未连接（键盘基准 C${base} / C${base + 1}）`, { code: "octave", baseOctave: base });
    }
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
    const editable = (t) => this._isTypingInInput(t);
    const bindings = new Map(KEYBOARD_BINDINGS.map((b) => [b.code, b]));
    const onKeyDown = (e) => {
      if (!this.keyboardEnabled || e.ctrlKey || e.metaKey || e.altKey || editable(e.target)) return;
      if (e.code === 'BracketLeft') { this.setOctaveOffset(this.octaveOffset - 1); return; }
      if (e.code === 'BracketRight') { this.setOctaveOffset(this.octaveOffset + 1); return; }
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) { this.controller.setPedal(1, 'kbd:Space'); this._spaceHeld = true; }
        return;
      }
      if (e.repeat) return;
      const binding = bindings.get(e.code);
      if (!binding) return;
      const midi = 48 + this.octaveOffset * 12 + binding.offset;
      if (midi < 21 || midi > 108) return;
      e.preventDefault();
      if (this.pressedKeyCodes.has(e.code)) return;
      this.pressedKeyCodes.set(e.code, midi);
      this.controller.press(midi, 0.72 + (Math.random() - 0.5) * 0.14, 'kbd:' + e.code);
    };
    const releaseOwned = (code) => {
      if (!this.pressedKeyCodes.has(code)) return false;
      const midi = this.pressedKeyCodes.get(code);
      this.pressedKeyCodes.delete(code);
      this.controller.release(midi, 'kbd:' + code);
      return true;
    };
    const onKeyUp = (e) => {
      if (e.key === 'Meta' || e.code === 'MetaLeft' || e.code === 'MetaRight') {
        for (const code of this.pressedKeyCodes.keys()) releaseOwned(code);
        if (this._spaceHeld) {
          this._spaceHeld = false;
          this.controller.setPedal(0, 'kbd:Space');
        }
        return;
      }
      if (e.code === 'Space') {
        if (this._spaceHeld || (this.keyboardEnabled && !editable(e.target))) e.preventDefault();
        if (this._spaceHeld) { this._spaceHeld = false; this.controller.setPedal(0, 'kbd:Space'); }
        return;
      }
      releaseOwned(e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    this._spaceHeld = false;
  }
}
