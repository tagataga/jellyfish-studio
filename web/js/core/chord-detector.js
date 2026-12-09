import { EventBus } from "./event-bus.js";

const PC_NAMES_FLAT = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const PC_NAMES_SHARP = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

const CHORD_PATTERNS = [
  { name: "", intervals: [0, 4, 7] },
  { name: "m", intervals: [0, 3, 7] },
  { name: "dim", intervals: [0, 3, 6] },
  { name: "aug", intervals: [0, 4, 8] },
  { name: "sus4", intervals: [0, 5, 7] },
  { name: "sus2", intervals: [0, 2, 7] },
  { name: "maj7", intervals: [0, 4, 7, 11] },
  { name: "7", intervals: [0, 4, 7, 10] },
  { name: "m7", intervals: [0, 3, 7, 10] },
  { name: "m(maj7)", intervals: [0, 3, 7, 11] },
  { name: "m7♭5", intervals: [0, 3, 6, 10] },
  { name: "dim7", intervals: [0, 3, 6, 9] },
  { name: "6", intervals: [0, 4, 7, 9] },
  { name: "m6", intervals: [0, 3, 7, 9] },
  { name: "add9", intervals: [0, 2, 4, 7] },
  { name: "m(add9)", intervals: [0, 2, 3, 7] },
  { name: "maj9", intervals: [0, 2, 4, 7, 11] },
  { name: "9", intervals: [0, 2, 4, 7, 10] },
  { name: "m9", intervals: [0, 2, 3, 7, 10] },
  { name: "7sus4", intervals: [0, 5, 7, 10] },
];

const PATTERN_MASKS = new Map(
  CHORD_PATTERNS.map((p) => [
    p.intervals.reduce((mask, iv) => mask | (1 << iv), 0),
    { suffix: p.name, size: p.intervals.length },
  ])
);

const DYAD_INTERVALS = {
  1: "m2", 2: "M2", 3: "m3", 4: "M3", 5: "P4",
  6: "TT", 7: "P5", 8: "m6", 9: "M6", 10: "m7", 11: "M7",
};

export function formatNote(midi, spelling = "flat") {
  if (!Number.isInteger(midi) || midi < 0 || midi > 127) return "";
  const names = spelling === "sharp" ? PC_NAMES_SHARP : PC_NAMES_FLAT;
  const octave = Math.floor(midi / 12) - 1;
  return `${names[((midi % 12) + 12) % 12]}${octave}`;
}

export function detectChordName(midis, spelling = "flat") {
  const names = spelling === "sharp" ? PC_NAMES_SHARP : PC_NAMES_FLAT;
  const notes = [...new Set(Array.from(midis ?? []).filter((m) => Number.isInteger(m) && m >= 0 && m <= 127))].sort((a, b) => a - b);
  if (notes.length === 0) return "";
  if (notes.length === 1) return formatNote(notes[0], spelling);
  const bassPc = notes[0] % 12;
  const pcs = [...new Set(notes.map((m) => m % 12))];
  if (pcs.length === 1) return `${names[pcs[0]]} (8va)`;
  if (pcs.length === 2) {
    const diff = (pcs[1] - pcs[0] + 12) % 12;
    return `${names[bassPc]} · ${DYAD_INTERVALS[diff] || ""}`;
  }
  const candidateRoots = [bassPc, ...pcs.filter((p) => p !== bassPc)];
  let best = null;
  for (const root of candidateRoots) {
    const mask = pcs.reduce((m, p) => m | (1 << ((p - root + 12) % 12)), 0);
    const pattern = PATTERN_MASKS.get(mask);
    if (!pattern) continue;
    const score = pattern.size * 10 + (root === bassPc ? 5 : 0);
    if (!best || score > best.score) {
      const slash = root === bassPc ? "" : ` / ${names[bassPc]}`;
      best = { label: `${names[root]}${pattern.suffix}${slash}`, score };
    }
  }
  if (best) return best.label;
  return pcs.slice(0, 5).map((p) => names[p]).join(" · ");
}

/** Audio-independent state, driven by the view's monotonic clock. */
export class ChordDetector extends EventBus {
  constructor({ spelling = "flat", attackMs = 30, sustainMs = 1200 } = {}) {
    super();
    this.spelling = spelling;
    this.attackMs = attackMs;
    this.sustainMs = sustainMs;
    this.held = new Set();
    this.onsets = new Map();
    this.pedal = false;
    this.attackAt = Infinity;
    this.dirty = false;
    this.signature = "";
  }

  note({ midi, pressed, active, time }) {
    if (!Number.isInteger(midi) || midi < 0 || midi > 127) return;
    if (pressed) {
      this.onsets.set(midi, time);
      if (this.attackAt === Infinity) this.attackAt = time + this.attackMs;
    }
    if (active) this.held.add(midi);
    else {
      this.held.delete(midi);
      if (!this.pedal) this.onsets.delete(midi);
    }
    this.dirty = true;
  }

  setPedal(down) {
    if (this.pedal === Boolean(down)) return;
    this.pedal = Boolean(down);
    if (!this.pedal) {
      for (const midi of this.onsets.keys()) {
        if (!this.held.has(midi)) this.onsets.delete(midi);
      }
    }
    this.dirty = true;
  }

  nextUpdateAt(now) {
    if (this.attackAt !== Infinity) return this.attackAt;
    if (this.dirty) return now;
    let next = Infinity;
    for (const [midi, start] of this.onsets) {
      if (!this.held.has(midi)) next = Math.min(next, start + this.sustainMs);
    }
    return next;
  }

  flush(now) {
    if (now < this.nextUpdateAt(now)) return;
    this.attackAt = Infinity;
    this.dirty = false;
    for (const [midi, start] of this.onsets) {
      if (!this.held.has(midi) && now >= start + this.sustainMs) this.onsets.delete(midi);
    }
    const midis = [...new Set([...this.held, ...this.onsets.keys()])].sort((a,b) => a-b);
    const signature = midis.join(",");
    if (signature === this.signature) return;
    this.signature = signature;
    this.emit("chord:change", { name: detectChordName(midis, this.spelling), midis });
  }
}
