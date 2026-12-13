import { parseMeter } from "./metronome.js";

const LETTERS = "CDEFGAB";
const NATURALS = [0, 2, 4, 5, 7, 9, 11];

export function diatonicStep(letter, octave) {
  return octave * 7 + LETTERS.indexOf(letter);
}

export const SIGNATURES = Object.fromEntries(
  ["C", "G", "F", "D", "Bb", "A", "Eb", "E", "Ab", "B", "Db", "F#"].map((key, i) => {
    const sharp = i === 0 || i % 2 === 1;
    const accidentals = (sharp ? "FCGDAE" : "BEADG").slice(0, Math.ceil(i / 2));
    const scale = NATURALS.map((pc, j) =>
      pc + (accidentals.includes(LETTERS[j]) ? (sharp ? 1 : -1) : 0));
    return [key, { accidentals, type: sharp ? "#" : "b", scale }];
  })
);

// Compare complete blocks so releasing a chord or adding a single leading
// tone cannot change the spelling of the preceding phrase mid-beat.
export function estimateKey(history) {
  const end = history.length - history.length % 8;
  const counts = Array(12).fill(0);
  for (let i = 0; i < end; i++) {
    for (const n of history[i].notes) counts[n.midi % 12]++;
  }
  let best = "C", cost = Infinity;
  for (const [key, { scale, accidentals }] of Object.entries(SIGNATURES)) {
    const outside = counts.reduce((sum, count, pc) => sum + (scale.includes(pc) ? 0 : count), 0);
    const score = outside + 0.4 * accidentals.length;
    if (score < cost) {
      best = key;
      cost = score;
    }
  }
  return best;
}

function splitHands(notes) {
  // Keep a compact low chord together across middle C. For two clusters,
  // favour the widest gap near the split, without sending high notes to bass.
  const low = notes[0].midi, high = notes.at(-1).midi;
  if (low < 60 && high <= 64 && high - low <= 12) return 65;
  let split = 60, gap = 4;
  for (let i = 1; i < notes.length; i++) {
    const a = notes[i - 1].midi, b = notes[i].midi;
    if (a <= 64 && b >= 55 && b - a > gap) {
      gap = b - a;
      split = b;
    }
  }
  return split;
}

export function prepareChord(notes, key) {
  const signature = SIGNATURES[key];
  const spelled = spellChord(notes, signature.type === "b");
  const split = splitHands(notes);
  for (const n of spelled) {
    n.clef = n.midi < split ? "bass" : "treble";
    if (key === "F#" && n.letter === "F" && !n.accidental &&
        !notes.some(other => other.midi === n.midi - 1)) {
      n.letter = "E";
      n.accidental = "#";
    }
    n.alter = n.accidental;
  }

  // An ottava applies to the entire staff. A wide chord that spans both
  // registers stays at concert pitch and the renderer extends its margins.
  const shifts = {};
  for (const clef of ["bass", "treble"]) {
    const part = spelled.filter(n => n.clef === clef);
    if (!part.length) continue;
    const low = part[0].midi, high = part.at(-1).midi;
    let shift = 0;
    if (high > 103 && low >= 96) shift = 2;
    else if (high > 91 && low >= 84 && high <= 103) shift = 1;
    else if (low < 29 && high <= 36) shift = -1;
    if (shift) {
      shifts[clef] = shift;
      for (const n of part) n.octave -= shift;
    }
  }
  return { notes: spelled, shifts };
}

function applySigns(notes, key, memory, tied) {
  const signature = SIGNATURES[key];
  for (const n of notes) {
    const id = n.clef + n.letter + n.octave;
    const conflict = notes.some(m => m !== n && m.clef === n.clef &&
      m.letter === n.letter && m.octave === n.octave);
    const implicit = signature.accidentals.includes(n.letter) ? signature.type : "";
    const current = memory.get(id) ?? implicit;
    n.accidental = !tied && (conflict || n.alter !== current) ? n.alter || "n" : "";
    if (!tied) memory.set(id, conflict ? "ambiguous" : n.alter);
  }
}

// 32 units per whole note. Subdivide only at bar lines and when a single
// standard (possibly dotted) note cannot represent the remaining duration.
const VALUES = [48, 32, 24, 16, 12, 8, 6, 4, 3, 2, 1];

export function transcribe(history, { bpm, meter, key }, offset = 0) {
  const keySig = key === "auto" ? estimateKey(history) : key;
  const signature = parseMeter(meter);
  const tickMs = 60000 / bpm / 8;
  const grid = signature.unit === 32 ? 1 : 2;
  const quantize = ms => {
    const ticks = ms / tickMs;
    if (Math.round(ticks) === 3) return 3; // dotted sixteenth
    return Math.max(grid, Math.round(ticks / grid) * grid);
  };
  const events = [];
  const memory = new Map();
  let position = 0;

  function append(length, chord) {
    let tied = false;
    while (length > 0) {
      const barStart = position % signature.ticks === 0;
      if (barStart) memory.clear();
      const available = Math.min(length, signature.ticks - position % signature.ticks);
      const ticks = VALUES.find(value => value <= available);
      const dotted = [3, 6, 12, 24, 48].includes(ticks);
      const notes = chord ? chord.notes.map(n => ({ ...n })) : [];
      applySigns(notes, keySig, memory, tied);
      events.push({ barStart, notes, shifts: chord?.shifts, rest: !chord,
        value: (dotted ? 48 : 32) / ticks, dotted, tied, tieNext: !!chord && ticks < length });
      position += ticks;
      length -= ticks;
      tied = !!chord;
    }
  }

  let timingError = 0;
  if (history.length) {
    const lead = Math.round(offset / tickMs / grid) * grid;
    append(lead % signature.ticks);
    timingError = offset - lead * tickMs;
  }
  for (const [i, event] of history.entries()) {
    const next = history[i + 1];
    const held = Math.max(...event.notes.map(n => (n.end ?? next?.t ?? event.t + tickMs * 8) - event.t));
    const ioi = next ? next.t - event.t : held;
    // Keep a short release gap legato. Cap abandoned captures so hours of
    // idle time cannot generate thousands of empty PDF pages.
    const duration = quantize(ioi + timingError);
    timingError = Math.max(-tickMs, Math.min(tickMs, timingError + ioi - duration * tickMs));
    const span = Math.min(duration, Math.max(32, 4 * signature.ticks));
    const sounded = ioi - held >= 4 * tickMs ? Math.min(span, quantize(held)) : span;
    append(sounded, prepareChord(event.notes, keySig));
    append(span - sounded);
  }
  return { keySig, events, signature };
}

// A black key can share a letter with either neighbour. Prefer the vacant
// letter before applying the signature preference, regardless of onset order.
export function spellChord(notes, preferFlats = false) {
  const pitches = new Set(notes.map(n => n.midi));
  return notes.map(({ midi }) => {
    const pc = midi % 12;
    let index = NATURALS.indexOf(pc);
    let accidental = "";
    if (index < 0) {
      const left = pitches.has(midi - 1);
      const right = pitches.has(midi + 1);
      const flat = left === right ? preferFlats : left;
      index = NATURALS.indexOf(pc + (flat ? 1 : -1));
      accidental = flat ? "b" : "#";
    }
    return { midi, letter: LETTERS[index], octave: Math.floor(midi / 12) - 1,
      accidental, clef: midi < 60 ? "bass" : "treble" };
  });
}
