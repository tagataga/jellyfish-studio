import { PEDAL_ZONES, VELOCITY_TIERS } from "./audio-engine.js";
import { EventBus } from "./event-bus.js";
import { BeatClock } from "./metronome.js";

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
    this.playbackOwner = null;
    this.playbackVisualOwners = new Set();
    this.playbackPedals = [];
    this.playbackDepth = 0;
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

  press(midi, velocity, source, visualOnly = false) {
    if (midi < 21 || midi > 108) return;
    if (!this.notes.has(midi)) this.notes.set(midi, new Map());
    const sources = this.notes.get(midi);
    const repeated = sources.has(source);
    if (!visualOnly && (repeated || ![...sources.keys()].some(owner => !this.playbackVisualOwners.has(owner)))) {
      this.audio.noteOn(midi, velocity);
    }
    const record = isLive(source) && (repeated || !hasLiveNote(sources));
    sources.set(source, velocity);
    const layer = velocity < VELOCITY_TIERS.ppMax ? "pp" : velocity > VELOCITY_TIERS.ffMin ? "ff" : "mf";
    this._queueVisual("key:visual", {
      midi, velocity, source, layer, record, pressed: true, active: true, pedalDown: this.depth >= PEDAL_ZONES.damp,
    });
  }

  release(midi, source, visualOnly = false) {
    const sources = this.notes.get(midi);
    if (!sources?.delete(source)) return;
    const active = sources.size > 0;
    if (!active) this.notes.delete(midi);
    if (!visualOnly && ![...sources.keys()].some(owner => !this.playbackVisualOwners.has(owner))) {
      this.audio.noteOff(midi);
    }
    this._queueVisual("key:visual", {
      midi, source, record: isLive(source) && !hasLiveNote(sources), pressed: false, active, pedalDown: this.depth >= PEDAL_ZONES.damp,
    });
  }

  setPedal(depth, source, visualOnly = false) {
    if (!Number.isFinite(depth)) return;
    const value = Math.max(0, Math.min(1, depth));
    if ((this.pedals.get(source) ?? 0) === value) return;
    if (value) this.pedals.set(source, value);
    else this.pedals.delete(source);
    const next = Math.max(0, ...this.pedals.values());
    if (!visualOnly) {
      if (this.playbackOwner) this._applyPlaybackPedalPlan();
      else if (next !== this.depth) this.audio.setPedalDepth(next);
    }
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

  releaseSource(source, visualOnly = false) {
    for (const midi of this.notes.keys()) this.release(midi, source, visualOnly);
    this.setPedal(0, source, visualOnly);
  }

  playbackNow() {
    this.audio.watchClock();
    return this.audio.ctx?.currentTime ?? 0;
  }

  schedulePlayback(event, when, source) {
    this.playbackOwner = source;
    const owner = "transport:" + source;
    if (event.type === "noteon") {
      const live = this.notes.get(event.midi);
      if (!live || !hasLiveNote(live)) {
        this.audio.noteOn(event.midi, Math.max(.16, Math.min(.98, event.velocity ?? .68)), when, owner);
      }
    } else if (event.type === "noteoff") {
      this.audio.noteOff(event.midi, when, owner);
    } else if (event.type === "pedal") {
      const depth = Math.max(0, Math.min(1, event.depth ?? Number(Boolean(event.down))));
      this.playbackPedals.push({ at: when, depth });
      this._applyPlaybackPedalPlan();
    }
  }

  _applyPlaybackPedalPlan() {
    const now = this.playbackNow();
    while (this.playbackPedals[0]?.at <= now) this.playbackDepth = this.playbackPedals.shift().depth;
    const live = Math.max(0, ...[...this.pedals]
      .filter(([owner]) => !this.playbackVisualOwners.has(owner)).map(([, depth]) => depth));
    this.audio.replacePlaybackPedalPlan(Math.max(live, this.playbackDepth),
      this.playbackPedals.map(({ at, depth }) => ({ at, depth: Math.max(live, depth) })));
  }

  displayPlayback(event, _when, source) {
    const owner = source === "replay" ? "replay" : "demo";
    this.playbackVisualOwners.add(owner);
    if (event.type === "noteon") this.press(event.midi, Math.max(.16, Math.min(.98, event.velocity ?? .68)), owner, true);
    else if (event.type === "noteoff") this.release(event.midi, owner, true);
    else if (event.type === "pedal") this.setPedal(event.depth ?? Number(Boolean(event.down)), owner, true);
  }

  cancelPlayback(source) {
    this.audio.cancelPlaybackSource("transport:" + source);
    this._clearPlaybackState(source);
  }

  finishPlayback(source) {
    this._clearPlaybackState(source);
    this.audio.finishPlaybackSource("transport:" + source);
  }

  _clearPlaybackState(source) {
    const owner = source === "replay" ? "replay" : "demo";
    this.releaseSource(owner, true);
    this.playbackVisualOwners.delete(owner);
    this.playbackOwner = null;
    this.playbackPedals = [];
    this.playbackDepth = 0;
    this._applyPlaybackPedalPlan();
  }

  setMetronome(settings) {
    if (settings) {
      if (this.beatClock) {
        this.beatClock.configure(settings);
        return;
      }
      const ctx = this.ensureRunning();
      this.beatClock = new BeatClock(ctx, this.audio.masterGain,
        accent => this.emit("metronome:beat", accent));
      this.beatClock.configure(settings);
      this.beatClock.start();
    } else {
      if (!this.beatClock) return;
      this.beatClock.stop();
      this.beatClock = null;
    }
    this.emit("metronome:state", Boolean(settings));
  }

  measureOffset(time) {
    return this.beatClock?.measureOffset(time) ?? 0;
  }

  panic() {
    this.setMetronome(null);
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
  needsResume() { return this.audio.needsResume(); }
  suspendForBackground() { return this.audio.suspendForBackground(); }
  resumeFromBackground() {
    this.audio.resumeFromBackground();
    // allNotesOff clears the engine pedal, but panic preserves locked sources.
    if (this.depth) this.audio.setPedalDepth(this.depth);
  }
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
