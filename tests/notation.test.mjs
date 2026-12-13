import test from "node:test";
import assert from "node:assert/strict";
import { diatonicStep, spellChord, estimateKey, prepareChord, transcribe } from "../web/js/core/notation.js";
import { DEFAULT_CLOCK } from "../web/js/core/metronome.js";
import { layoutChord } from "../web/js/ui/staff-svg.js";
import { KeyboardGeometry } from "../web/js/core/keyboard-geometry.js";

const chord = (...keys) => keys.map(midi => ({ midi }));
const step = n => diatonicStep(n.letter, n.octave);

test("left black + white and right black + white spell as seconds", () => {
  for (const black of [61, 63, 66, 68, 70]) {
    for (const flats of [true, false]) {
      const [white, sharp] = spellChord(chord(black + 1, black), flats);
      assert.equal(step(white) - step(sharp), 1);
      assert.equal(sharp.accidental, "#");
      const [base, flat] = spellChord(chord(black - 1, black), flats);
      assert.equal(step(flat) - step(base), 1);
      assert.equal(flat.accidental, "b");
    }
  }
});

test("one finger on the white side of each black key's right edge records both pitches", () => {
  const geometry = new KeyboardGeometry();
  geometry.updateViewport({ mode: "zoom", trackRects: [
    { left: 0, top: 0, width: 350, height: 200, range: [60, 71] },
  ] });
  for (const { midi, right } of geometry.tracks[0].blackBySeam.values()) {
    const hits = geometry.hitTest(right + 1, 50);
    assert.deepEqual(hits.map(n => n.midi), [midi + 1, midi]);
    assert.equal(new Set(spellChord(hits).map(step)).size, 2);
  }
});

test("C C# D uses three distinct heads, explicit natural and separate signs", () => {
  const notes = spellChord(chord(60, 61, 62)).map(n => ({ ...n, step: step(n) }));
  assert.equal(layoutChord(notes), 3);
  assert.equal(notes[0].accidental, "n");
  assert.notEqual(notes[0].signColumn, notes[1].signColumn);
  assert.ok(notes.slice(1).every((n, i) => n.xShift - notes[i].xShift > 15.2));
});

const note = (t, midi, ms) => ({ t, notes: [{ midi, end: t + ms }] });
const score = (events, opts = {}) => transcribe(events, { ...DEFAULT_CLOCK, ...opts }).events;

test("infer G from a complete scale, keep partial phrase stable, allow explicit F", () => {
  const history = [67, 69, 71, 72, 74, 76, 78, 79].map((n, i) => note(i * 500, n, 500));
  assert.equal(estimateKey(history.slice(0, 7)), "C");
  assert.equal(estimateKey(history), "G");
  assert.equal(estimateKey([...history, note(4000, 65, 500)]), "G");
  assert.equal(transcribe(history, { ...DEFAULT_CLOCK, key: "F" }).keySig, "F");
});

test("signature accidentals apply per octave, restore within bar, reset at next bar", () => {
  const history = [66, 65, 65, 77, 66, 65, 66].map((n, i) => note(i * 500, n, 500));
  const signs = score(history, { key: "G" }).map(e => e.notes[0].accidental);
  assert.deepEqual(signs, ["", "n", "", "n", "", "n", "#"]);
  assert.equal(score([note(0, 70, 500)], { key: "F" })[0].notes[0].accidental, "");
  assert.equal(score([note(0, 65, 500)], { key: "F#" })[0].notes[0].letter, "E");
});

test("preserve sounding MIDI for A0–C8, use common ottava only for compatible pitches", () => {
  for (let midi = 21; midi <= 108; midi++) {
    const { notes: [n], shifts } = prepareChord(chord(midi), "C");
    assert.equal(n.midi, midi);
    assert.equal(n.octave + (shifts[n.clef] || 0), Math.floor(midi / 12) - 1);
  }
  assert.deepEqual(prepareChord(chord(21, 108), "C").shifts, { bass: -1, treble: 2 });
  assert.deepEqual(prepareChord(chord(93, 96), "C").shifts, { treble: 1 });
  assert.deepEqual(prepareChord(chord(72, 108), "C").shifts, {});
});

test("keep left-hand chord across middle C and split two clusters", () => {
  const clefs = keys => prepareChord(chord(...keys), "C").notes.map(n => n.clef);
  assert.deepEqual(clefs([52, 57, 64]), ["bass", "bass", "bass"]);
  assert.deepEqual(clefs([48, 55, 60, 72, 76]), ["bass", "bass", "bass", "treble", "treble"]);
});

test("quantize releases, dots, short gaps and rests using quarter-note BPM", () => {
  for (const [ms, value] of [[125, 16], [250, 8], [500, 4], [1000, 2], [2000, 1]]) {
    assert.equal(score([note(0, 60, ms)])[0].value, value);
  }
  assert.equal(score([note(0, 60, 750)])[0].dotted, true);
  assert.equal(score([note(0, 60, 1000)], { bpm: 60 })[0].value, 4);
  const phrase = score([note(0, 60, 310), note(500, 64, 250), note(1250, 69, 125)]);
  assert.deepEqual(phrase.map(e => [e.value, e.rest]), [[4,false], [8,false], [4,true], [16,false]]);
});

test("split at real meter boundaries and carry ties over a bar or pickup", () => {
  const events = score([note(0, 61, 2000)], { meter: "6/8" });
  assert.deepEqual(events.map(e => [e.value, e.dotted, e.tied, e.barStart]),
    [[2,true,false,true], [4,false,true,true]]);
  assert.ok(events[0].tieNext);
  assert.equal(events[1].notes[0].accidental, "");
  const pickup = transcribe([note(0, 64, 750)], DEFAULT_CLOCK, 1500);
  assert.ok(pickup.events[0].rest && pickup.events[2].tied);
});
