export class Transport {
  constructor(options) {
    this.now = options.now;
    this.scheduleAudio = options.scheduleAudio;
    this.emitVisual = options.emitVisual;
    this.cancelPlayback = options.cancelPlayback;
    this.finishPlayback = options.finishPlayback;
    this.emit = options.emit ?? (() => {});
    this.setIntervalFn = options.setIntervalFn ?? ((callback, ms) => globalThis.setInterval(callback, ms));
    this.clearIntervalFn = options.clearIntervalFn ?? (id => globalThis.clearInterval(id));
    this.requestFrame = options.requestFrame ?? (callback => globalThis.requestAnimationFrame(callback));
    this.cancelFrame = options.cancelFrame ?? (id => globalThis.cancelAnimationFrame(id));
    this.tickMs = 25;
    this.horizonSec = 0.12;
    this.leadSec = 0.025;
    this.events = [];
    this.durationMs = 0;
    this.source = null;
    this.state = 'stopped';
    this.tempo = 1;
    this.positionMs = 0;
    this.startPosition = 0;
    this.anchorSec = 0;
    this.cursor = 0;
    this.timer = null;
    this.frameId = null;
    this.visualQueue = [];
    this.generation = 0;
  }

  load(payload, source = 'demo') {
    this.teardown();
    this.source = source;
    this.events = (payload?.events ?? []).filter(ev => Number.isFinite(ev.ms) && ev.ms >= 0).sort((a,b) => a.ms-b.ms);
    this.durationMs = Math.max(this.events.at(-1)?.ms ?? 0, Number.isFinite(payload?.durationMs) ? payload.durationMs : 0);
    this.positionMs = 0;
    this.tempo = 1;
    this.state = 'loaded';
    this.emit('transport:state', this.snapshot());
  }

  play() {
    if (!this.source || !this.events.length || this.state === 'playing') return;
    if (this.state === 'stopped') this.positionMs = 0;
    this.startPosition = this.clampPosition(this.positionMs);
    this.beginTimeline();
  }

  resume() {
    this.play();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.positionMs = this.trackPosition();
    this.state = 'paused';
    this.teardown();
    this.emit('transport:state', this.snapshot());
  }

  seek(ms) {
    if (!this.source) return;
    const target = this.clampPosition(ms);
    const wasPlaying = this.state === 'playing';
    if (wasPlaying) this.teardown();
    this.positionMs = target;
    this.startPosition = target;
    this.state = wasPlaying ? 'playing' : (this.state === 'stopped' ? 'loaded' : this.state);
    if (wasPlaying) this.beginTimeline();
    else this.emit('transport:state', this.snapshot());
  }

  setTempo(rate) {
    if (!this.source || !Number.isFinite(rate)) return;
    const clamped = Math.min(1.5, Math.max(0.5, rate));
    if (this.state === 'playing') {
      this.positionMs = this.trackPosition();
      this.teardown();
      this.tempo = clamped;
      this.startPosition = this.positionMs;
      this.beginTimeline();
    } else {
      this.tempo = clamped;
      this.emit('transport:state', this.snapshot());
    }
  }

  stop() {
    if (!this.source) return;
    this.positionMs = 0;
    this.startPosition = 0;
    this.state = 'stopped';
    this.teardown();
    this.emit('transport:state', this.snapshot());
  }

  beginTimeline() {
    this.generation += 1;
    this.cursor = this.firstDueIndex();
    this.anchorSec = this.now() + this.leadSec;
    this.state = 'playing';
    const generation = this.generation;
    this.timer = this.setIntervalFn(() => { if (generation === this.generation) this.tick(); }, this.tickMs);
    this.scheduleFrame();
    this.emit('transport:state', this.snapshot());
    if (generation !== this.generation) return;
    const pedal = this.pedalAtStart();
    if (pedal) {
      this.scheduleAudio(pedal, this.anchorSec, this.source);
      if (generation !== this.generation) return;
      this.visualQueue.push({ ev: pedal, when: this.anchorSec });
    }
    this.tick();
  }

  teardown(naturalEnd = false) {
    this.generation += 1;
    const wasRunning = this.timer !== null;
    if (wasRunning) {
      this.clearIntervalFn(this.timer);
      this.timer = null;
    }
    if (this.frameId !== null) {
      this.cancelFrame(this.frameId);
      this.frameId = null;
    }
    if (wasRunning) {
      if (naturalEnd) this.finishPlayback(this.source);
      else this.cancelPlayback(this.source);
    }
    this.visualQueue = [];
  }

  tick() {
    if (this.state !== 'playing') return;
    const nowSec = this.now();
    const limit = nowSec + this.horizonSec;
    while (this.cursor < this.events.length) {
      const ev = this.events[this.cursor];
      const when = this.anchorSec + (ev.ms - this.startPosition) / (1000 * this.tempo);
      if (when > limit) break;
      const scheduled = Math.max(when, nowSec);
      const generation = this.generation;
      this.scheduleAudio(ev, scheduled, this.source);
      if (generation !== this.generation) return;
      this.visualQueue.push({ ev, when: scheduled });
      this.cursor += 1;
    }
    this.checkEnd(nowSec);
  }

  scheduleFrame() {
    const generation = this.generation;
    this.frameId = this.requestFrame(() => {
      if (generation !== this.generation || this.state !== 'playing') return;
      this.frameId = null;
      this.flushVisuals();
      if (generation !== this.generation) return;
      this.emit('transport:progress', this.snapshot());
      if (generation === this.generation) this.scheduleFrame();
    });
  }

  flushVisuals() {
    const nowSec = this.now();
    const generation = this.generation;
    while (generation === this.generation && this.visualQueue[0]?.when <= nowSec) {
      const { ev, when } = this.visualQueue.shift();
      this.emitVisual(ev, when, this.source);
    }
  }

  checkEnd(nowSec) {
    const endSec = this.anchorSec + (this.durationMs - this.startPosition) / (1000 * this.tempo);
    if (this.cursor >= this.events.length && this.visualQueue.length === 0 && nowSec >= endSec + 0.05) {
      this.positionMs = this.durationMs;
      this.state = 'stopped';
      this.teardown(true);
      this.emit('transport:state', this.snapshot());
    }
  }

  firstDueIndex() {
    const nowMs = this.positionMs;
    let index = 0;
    while (index < this.events.length && this.events[index].ms < nowMs) index += 1;
    return index;
  }

  pedalAtStart() {
    // If a real CC64 lands at the new position, let it supply the depth.
    for (let i = this.cursor; this.events[i]?.ms === this.startPosition; i++) {
      if (this.events[i].type === 'pedal') return null;
    }
    for (let i = this.cursor - 1; i >= 0; i--) {
      const event = this.events[i];
      if (event.type !== 'pedal') continue;
      const depth = event.depth ?? Number(Boolean(event.down));
      return depth > 0 ? { type: 'pedal', depth, ms: this.startPosition } : null;
    }
    return null;
  }

  trackPosition() {
    const elapsed = Math.max(0, this.now() - this.anchorSec);
    return this.clampPosition(this.startPosition + elapsed * 1000 * this.tempo);
  }

  clampPosition(ms) {
    if (!Number.isFinite(ms)) return 0;
    return Math.min(this.durationMs, Math.max(0, ms));
  }

  snapshot() {
    return {
      state: this.state,
      source: this.source,
      positionMs: this.state === 'playing' ? this.trackPosition() : this.positionMs,
      durationMs: this.durationMs,
      tempo: this.tempo
    };
  }
}
