/** Shared playback facade; live input lives in core/midi-input.js. */
import { DEMO_PERFORMANCES, parseMidiArrayBuffer } from "./core/demo-repertoire.js";
import { MidiInput } from "./core/midi-input.js";
import { Transport } from "./core/transport.js";
export { KEYBOARD_BINDINGS } from "./core/midi-input.js";
export { DEMO_PERFORMANCES };

export class MidiBridge extends MidiInput {
  constructor(controller) {
    super(controller);
    this.listeners.demoState = new Set();
    this.listeners["transport:state"] = new Set();
    this.listeners["transport:progress"] = new Set();
    this.demoPlayingKey = null;
    this._playback = null;
    this._demoCache = new Map();
    this._externalCatalog = null;
    this._playEpoch = 0;
    this.transport = new Transport({
      now: () => controller.playbackNow(),
      scheduleAudio: (event, when, source) => controller.schedulePlayback(event, when, source),
      emitVisual: (event, when, source) => controller.displayPlayback(event, when, source),
      cancelPlayback: source => controller.cancelPlayback(source),
      finishPlayback: source => controller.finishPlayback(source),
      emit: (type, state) => this._transportEvent(type, state),
      requestFrame: cb => window.requestAnimationFrame(cb),
      cancelFrame: id => window.cancelAnimationFrame(id),
    });
  }

  _transportEvent(type, state) {
    const meta = this._playback;
    this._emit(type, { ...state, name: meta?.name ?? "", key: meta?.key ?? null });
    if (type !== "transport:state") return;
    if (state.state === "loaded") return;
    const demo = meta && meta.source !== "replay";
    this.demoPlayingKey = demo && state.state !== "stopped" ? meta.key : null;
    const playing = Boolean(demo && state.state === "playing");
    // 暂停恢复、跳转和变速也会再次进入 playing；每次选曲只通知一次起奏。
    const started = playing && !meta.started;
    if (started) meta.started = true;
    this._emit("demoState", { playing, started, key: this.demoPlayingKey, name: meta?.name ?? "" });
    if (state.state === "stopped") this._playback = null;
  }

  _loadPlayback(parsed, source, key, name) {
    if (!parsed?.events?.length) return false;
    this.controller.ensureRunning();
    this._playback = { source, key, name };
    this.transport.load(parsed, source);
    this.transport.play();
    return true;
  }

  setExternalCatalog(catalog) {
    this._externalCatalog = catalog ?? null;
    for (const key of [...this._demoCache.keys()]) {
      if (!Object.hasOwn(DEMO_PERFORMANCES, key)) this._demoCache.delete(key);
    }
  }

  async playDemo(demoKey) {
    const demo = this._externalCatalog?.performances?.[demoKey] ?? DEMO_PERFORMANCES[demoKey];
    if (!demo) return;
    const externalBytes = demo.isExternal ? this._externalCatalog?.getMidiBytes(demoKey) : null;
    if (!demo.midiUrl && !externalBytes) return;
    this.stopPlayback();
    this.controller.ensureRunning();
    const epoch = this._playEpoch;
    this._playback = { source: "demo", key: demoKey, name: demo.name, pending: true };
    this.demoPlayingKey = demoKey;
    this._emit("demoState", { playing: false, pending: true, key: demoKey, name: demo.name });
    try {
      let parsed = this._demoCache.get(demoKey);
      if (!parsed) {
        if (externalBytes) {
          parsed = parseMidiArrayBuffer(externalBytes.buffer.slice(externalBytes.byteOffset, externalBytes.byteOffset + externalBytes.byteLength));
        } else {
          const response = await fetch(demo.midiUrl);
          if (!response.ok) throw new Error("HTTP " + response.status);
          parsed = parseMidiArrayBuffer(await response.arrayBuffer());
        }
        this._demoCache.set(demoKey, parsed);
      }
      if (epoch !== this._playEpoch) return;
      if (!this._loadPlayback(parsed, "demo", demoKey, demo.name)) this.stopPlayback();
    } catch (error) {
      if (epoch !== this._playEpoch) return;
      console.error("Failed to load demo MIDI:", error);
      this.stopPlayback();
    }
  }

  playParsedMidi(parsed, name = "本地 MIDI") {
    this.stopPlayback();
    this._loadPlayback(parsed, "file", "__custom_midi__", name);
  }

  playReplay(parsed) {
    this.stopPlayback();
    this._loadPlayback(parsed, "replay", null, "演奏回放");
  }

  pausePlayback() {
    if (this._playback?.pending) this.stopPlayback();
    else this.transport.pause();
  }

  resumePlayback() {
    if (!this._playback || this._playback.pending) return;
    this.controller.ensureRunning();
    this.transport.resume();
  }

  seekPlayback(ms) { if (this._playback && !this._playback.pending) this.transport.seek(ms); }
  setPlaybackTempo(rate) { if (this._playback && !this._playback.pending) this.transport.setTempo(rate); }

  stopPlayback() {
    this._playEpoch++;
    if (this._playback?.pending) {
      this._playback = null;
      this.demoPlayingKey = null;
      this._emit("demoState", { playing: false, key: null, name: "" });
    }
    if (this.transport.state !== "stopped") this.transport.stop();
  }

  stopDemo() {
    if (this._playback?.source === "demo" || this._playback?.source === "file") this.stopPlayback();
  }

  stopReplay() {
    if (this._playback?.source === "replay") this.stopPlayback();
  }
}
