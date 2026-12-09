import { PEDAL_ZONES, VELOCITY_TIERS } from "./audio-engine.js";
import { EventBus } from "./event-bus.js";

function isMomentary(source) {
  return source.startsWith("touch:") || source.startsWith("kbd:") || source === "ui-pedal";
}

function isLive(source) {
  return source !== "demo" && source !== "replay";
}

function hasLiveNote(sources) {
  for (const source of sources.keys()) {
    if (isLive(source)) return true;
  }
  return false;
}

export class PianoController extends EventBus {
  constructor(audio, scheduleFrame, pauseTransport) {
    super();
    this.audio = audio;
    this.scheduleFrame = scheduleFrame;
    this.pauseTransport = pauseTransport;
    this.notes = new Map();
    this.pedals = new Map();
    this.depth = 0;
    this.livePedalDown = false;
    this.queue = [];
  }

  _queueVisual(type, payload) {
    this.queue.push([type, { ...payload, time: performance.now() }]);
    if (this.queue.length !== 1) return;
    this.scheduleFrame(() => {
      const events = this.queue;
      this.queue = [];
      for (const [name, event] of events) this.emit(name, event);
    });
  }

  press(midi, velocity, source) {
    if (midi < 21 || midi > 108) return;
    if (!this.notes.has(midi)) this.notes.set(midi, new Map());
    const sources = this.notes.get(midi);
    const repeated = sources.has(source);
    if (!sources.size || repeated) this.audio.noteOn(midi, velocity);
    const record = isLive(source) && (repeated || !hasLiveNote(sources));
    sources.set(source, velocity);
    const layer = velocity < VELOCITY_TIERS.ppMax ? "pp" : velocity > VELOCITY_TIERS.ffMin ? "ff" : "mf";
    this._queueVisual("key:visual", {
      midi, velocity, source, layer, record, pressed: true, active: true, pedalDown: this.depth >= PEDAL_ZONES.damp,
    });
  }

  release(midi, source) {
    const sources = this.notes.get(midi);
    if (!sources?.delete(source)) return;
    const active = sources.size > 0;
    if (!active) {
      this.notes.delete(midi);
      this.audio.noteOff(midi);
    }
    this._queueVisual("key:visual", {
      midi, source, record: isLive(source) && !hasLiveNote(sources), pressed: false, active, pedalDown: this.depth >= PEDAL_ZONES.damp,
    });
  }

  setPedal(depth, source) {
    const value = Math.max(0, Math.min(1, depth));
    if ((this.pedals.get(source) ?? 0) === value) return;
    if (value) this.pedals.set(source, value);
    else this.pedals.delete(source);
    const next = Math.max(0, ...this.pedals.values());
    if (next !== this.depth) this.audio.setPedalDepth(next);
    this.depth = next;
    const liveDown = [...this.pedals].some(([owner, level]) => isLive(owner) && level >= PEDAL_ZONES.damp);
    const record = liveDown !== this.livePedalDown;
    this.livePedalDown = liveDown;
    this._queueVisual("pedal:change", {
      source, record, liveDown, depth: next, down: next >= PEDAL_ZONES.damp, locked: this.pedalLocked,
    });
  }

  get pedalLocked() {
    return this.pedals.has("ui-lock");
  }

  releaseSource(source) {
    for (const midi of this.notes.keys()) this.release(midi, source);
    this.setPedal(0, source);
  }

  panic() {
    this.pauseTransport();
    for (const [midi, sources] of this.notes) {
      for (const source of sources.keys()) {
        if (isMomentary(source)) this.release(midi, source);
      }
    }
    for (const source of this.pedals.keys()) {
      if (isMomentary(source)) this.setPedal(0, source);
    }
  }

  unlock() { return this.audio.unlock(); }
  ensureRunning() { return this.audio.ensureRunning(); }
  enterPerformance() { return this.audio.enterPerformance(); }
  setVolume(value) { return this.audio.setVolume(value); }
  setProfile(profile) { return this.audio.setProfile(profile); }
  setTuning(hz) { return this.audio.setTuning(hz); }
  setSpace(space) { return this.audio.setSpace(space); }
  loadLocalSamples(samples, onProgress) { return this.audio.loadLocalSamples(samples, onProgress); }
  getLoadedLayerSummary() { return this.audio.getLoadedLayerSummary(); }
  get profile() { return this.audio.profile; }
  get tuningA4() { return this.audio.tuningA4; }
}
