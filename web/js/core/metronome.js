// BPM always denotes quarter notes, including compound and additive meters.
export function parseMeter(input) {
  const match = /^(\d{1,2}(?:\+\d{1,2})*)\/(1|2|4|8|16|32)$/.exec(input.trim());
  if (!match) return null;
  const groups = match[1].split("+").map(Number);
  const beats = groups.reduce((sum, n) => sum + n, 0);
  if (beats > 32 || groups.includes(0)) return null;
  const unit = Number(match[2]);
  if (groups.length === 1 && beats > 3) {
    groups.length = 0;
    let remaining = beats;
    while (remaining > 0) {
      const size = remaining === 3 || (unit >= 8 && remaining % 3 === 0) ? 3 : 2;
      groups.push(size);
      remaining -= size;
    }
  }
  const accents = Array(beats).fill(0);
  let start = 0;
  for (const group of groups) {
    accents[start] = start === 0 ? 2 : 1;
    start += group;
  }
  return { beats, unit, accents, ticks: beats * 32 / unit };
}

export const DEFAULT_CLOCK = { bpm: 120, meter: "4/4", volume: 45, key: "auto" };

// The interval only fills the lookahead queue. Web Audio owns onset timing.
export class BeatClock {
  constructor(ctx, destination, pulse) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.connect(destination);
    this.pulse = pulse;
    this.pending = [];
  }

  configure({ meter, bpm, volume }) {
    const now = this.ctx.currentTime;
    const signature = parseMeter(meter);
    const interval = 240 / (bpm * signature.unit);
    if (!this.signature) {
      this.origin = now + .035;
      this.index = 0;
      this.output.gain.value = volume / 100;
    } else {
      // Preserve beat phase when changing speed. Already queued clicks
      // stay in the lookahead window, so the new grid starts after them.
      const next = this.origin + this.index * this.interval;
      if (this.meter !== meter) {
        this.index = 0;
        this.origin = Math.min(next, now + .12);
      } else if (interval !== this.interval) {
        const remaining = Math.min(1, (next - now) / this.interval);
        this.origin = now + remaining * interval - this.index * interval;
      }
      this.output.gain.setTargetAtTime(volume / 100, now, .005);
    }
    this.meter = meter;
    this.signature = signature;
    this.interval = interval;
  }

  measureOffset(time) {
    const elapsed = (this.ctx.currentTime - this.origin) * 1000 + time - performance.now();
    const duration = this.interval * this.signature.beats * 1000;
    return ((elapsed % duration) + duration) % duration;
  }

  start() {
    this.fill();
    this.timer = setInterval(() => this.fill(), 20);
  }

  fill() {
    const now = this.ctx.currentTime;
    const { beats, accents } = this.signature;
    // Skip missed beats after a stalled main thread instead of bursting.
    this.index = Math.max(this.index, Math.ceil((now - this.origin) / this.interval));
    while (this.origin + this.index * this.interval <= now + .12) {
      const at = this.origin + this.index * this.interval;
      const accent = accents[this.index % beats];
      this.click(at, accent);
      this.pending.push({ at, accent });
      this.index++;
    }
    while (this.pending.length && this.pending[0].at <= now) {
      const beat = this.pending.shift();
      if (now - beat.at < .08) this.pulse(beat.accent);
    }
  }

  click(at, accent) {
    const osc = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    const pitch = [760, 1080, 1500][accent];
    osc.frequency.setValueAtTime(pitch * 1.45, at);
    osc.frequency.exponentialRampToValueAtTime(pitch, at + .009);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime([.32, .48, .68][accent], at + .001);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + .043);
    osc.connect(envelope);
    envelope.connect(this.output);
    osc.start(at);
    osc.stop(at + .045);
  }

  stop() {
    clearInterval(this.timer);
    const now = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(0, now, .003);
    setTimeout(() => this.output.disconnect(), 25);
  }
}
