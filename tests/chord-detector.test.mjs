import test from "node:test";
import assert from "node:assert/strict";
import { ChordDetector, detectChordName, formatNote } from "../web/js/core/chord-detector.js";

test("names major, minor and seventh chords using octave-independent masks", () => {
  assert.equal(detectChordName([67, 60, 64, 72]), "C");
  assert.equal(detectChordName([60, 63, 67]), "Cm");
  assert.equal(detectChordName([62, 66, 69, 72]), "D7");
  assert.equal(detectChordName([61, 65, 68, 72]), "D♭maj7");
  assert.equal(detectChordName([60, 72]), "C (8va)");
});

test("names inversions with the actual lowest pitch and defaults to flats", () => {
  assert.equal(detectChordName([72, 64, 67]), "C / E");
  assert.equal(detectChordName([61, 58, 66]), "G♭ / B♭");
  assert.equal(detectChordName([61]), "D♭4");
  assert.equal(detectChordName([59, 60]), "B · m2");
  assert.equal(formatNote(66, "sharp"), "F♯4");
  assert.equal(detectChordName([65, 61, 68], "sharp"), "C♯");
});

function rig() {
  const detector = new ChordDetector();
  const changes = [];
  detector.on("chord:change", info => changes.push(info));
  const press = (midi, time) => detector.note({midi, pressed:true, active:true, time});
  const release = (midi, time) => detector.note({midi, pressed:false, active:false, time});
  return { detector, changes, press, release };
}

test("batches attacks within 30 ms without publishing intermediate notes", () => {
  const {detector,changes,press} = rig();
  press(60,0); press(64,11); press(67,29);
  detector.flush(29);
  assert.deepEqual(changes,[]);
  assert.equal(detector.nextUpdateAt(29),30);
  detector.flush(30); detector.flush(60);
  assert.deepEqual(changes,[{name:"C",midis:[60,64,67]}]);
});

test("ages pedal-sustained notes from attack, but never ages held notes", () => {
  const {detector,changes,press,release} = rig();
  detector.setPedal(true);
  press(60,0); press(64,10); press(67,20);
  detector.flush(30);
  release(60,500); release(64,600);
  detector.flush(600);
  assert.equal(detector.nextUpdateAt(600),1200);
  detector.flush(1199);
  assert.deepEqual(changes.at(-1).midis,[60,64,67]);
  detector.flush(1200);
  assert.deepEqual(changes.at(-1).midis,[64,67]);
  detector.flush(1300);
  assert.deepEqual(changes.at(-1).midis,[67]);
  release(67,1600); detector.flush(1600);
  assert.deepEqual(changes.at(-1).midis,[]);
});

test("pedal release immediately drops only notes that are not held", () => {
  const {detector,changes,press,release} = rig();
  detector.setPedal(true);
  press(60,0); press(64,5); detector.flush(30);
  release(60,60); detector.flush(60);
  assert.deepEqual(changes.at(-1).midis,[60,64]);
  detector.setPedal(false); detector.flush(61);
  assert.deepEqual(changes.at(-1).midis,[64]);
  detector.setPedal(true); detector.flush(62);
  assert.deepEqual(changes.at(-1).midis,[64]);
});
