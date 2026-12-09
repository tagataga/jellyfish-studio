import assert from "node:assert/strict";
import test from "node:test";
import { PianoController } from "../web/js/core/piano-controller.js";
import { MidiBridge } from "../web/js/midi-bridge.js";

function setup() {
  const calls = [];
  const frames = [];
  const audio = {
    noteOn: (...args) => calls.push(["on", ...args]),
    noteOff: (...args) => calls.push(["off", ...args]),
    setPedalDepth: (depth) => calls.push(["pedal", depth]),
  };
  const piano = new PianoController(audio, (render) => frames.push(render), () => calls.push(["pause"]));
  return { piano, calls, frames };
}

for (const first of ["touch:1", "demo"]) {
  test(`shared note stays active when ${first} releases first`, () => {
    const { piano, calls, frames } = setup();
    const active = [];
    piano.on("key:visual", (event) => active.push(event.active));
    piano.press(60, 0.4, "touch:1");
    piano.press(60, 0.9, "demo");
    piano.release(60, first);
    piano.release(60, first);
    assert.deepEqual(calls, [["on", 60, 0.4]]);
    piano.release(60, first === "demo" ? "touch:1" : "demo");
    assert.deepEqual(calls, [["on", 60, 0.4], ["off", 60]]);
    frames.shift()();
    assert.deepEqual(active, [true, true, true, false]);
  });
}

test("a repeat strikes again without adding another owner", () => {
  const { piano, calls } = setup();
  piano.press(60, 0.3, "kbd:KeyQ");
  piano.press(60, 0.8, "kbd:KeyQ");
  piano.release(60, "kbd:KeyQ");
  assert.deepEqual(calls, [["on", 60, 0.3], ["on", 60, 0.8], ["off", 60]]);
});

test("pedal restores the deepest remaining source, including half pedal", () => {
  const { piano, calls } = setup();
  piano.setPedal(0.4, "midi:port1");
  piano.setPedal(1, "ui-lock");
  piano.setPedal(0.6, "demo");
  piano.setPedal(0, "ui-lock");
  piano.releaseSource("demo");
  piano.setPedal(0, "midi:port1");
  assert.deepEqual(calls, [["pedal", 0.4], ["pedal", 1], ["pedal", 0.6], ["pedal", 0.4], ["pedal", 0]]);
});

test("disconnecting a MIDI input releases only its notes and pedal", async (t) => {
  const { piano, calls } = setup();
  const first = { type: "input", id: "port1", state: "connected" };
  const second = { type: "input", id: "port2", state: "connected" };
  const access = { inputs: new Map([[first.id, first], [second.id, second]]) };
  t.mock.method(MidiBridge.prototype, "_bindKeyboard", () => {});
  navigator.requestMIDIAccess = async () => access;
  t.after(() => { delete navigator.requestMIDIAccess; });
  const bridge = new MidiBridge(piano);
  assert.equal(await bridge.initWebMidi(), true);

  first.onmidimessage({ data: [0x90, 60, 100] });
  first.onmidimessage({ data: [0x90, 64, 100] });
  second.onmidimessage({ data: [0x90, 64, 80] });
  piano.press(64, 0.5, "touch:1");
  first.onmidimessage({ data: [0xb0, 64, 127] });
  second.onmidimessage({ data: [0xb0, 64, 63] });
  calls.length = 0;

  first.state = "disconnected";
  access.inputs.delete(first.id);
  access.onstatechange({ port: first });
  assert.deepEqual(calls, [["off", 60], ["pedal", 63 / 127]]);

  second.onmidimessage({ data: [0x80, 64, 0] });
  assert.equal(calls.length, 2);
  piano.release(64, "touch:1");
  second.onmidimessage({ data: [0xb0, 64, 0] });
  assert.deepEqual(calls.slice(2), [["off", 64], ["pedal", 0]]);
});

test("panic pauses playback and clears momentary inputs while preserving MIDI and the lock", () => {
  const { piano, calls } = setup();
  piano.press(60, 0.5, "touch:2");
  piano.press(60, 0.8, "midi:port1");
  piano.press(62, 0.6, "kbd:KeyW");
  for (const source of ["ui-lock", "kbd:Space", "touch:7", "ui-pedal"]) piano.setPedal(1, source);
  calls.length = 0;
  piano.panic();
  assert.deepEqual(calls, [["pause"], ["off", 62]]);
  assert.equal(piano.pedalLocked, true);
  piano.release(60, "midi:port1");
  piano.setPedal(0, "ui-lock");
  assert.deepEqual(calls.slice(2), [["off", 60], ["pedal", 0]]);
});

test("recorded input keeps overlapping fingers and excludes the demo pedal", () => {
  const { piano, frames } = setup();
  const notes = [];
  const pedal = [];
  piano.on("key:visual", ({ record, pressed }) => { if (record) notes.push(pressed); });
  piano.on("pedal:change", ({ record, liveDown }) => { if (record) pedal.push(liveDown); });
  piano.press(60, 0.8, "demo");
  piano.press(60, 0.6, "touch:1");
  piano.press(60, 0.7, "touch:2");
  piano.release(60, "touch:1");
  piano.release(60, "touch:2");
  piano.setPedal(1, "demo");
  piano.setPedal(1, "kbd:Space");
  piano.setPedal(0, "kbd:Space");
  piano.releaseSource("demo");
  frames.shift()();
  assert.deepEqual(notes, [true, false]);
  assert.deepEqual(pedal, [true, false]);
});

test("input reaches audio synchronously and ordered visuals share one frame", () => {
  const { piano, calls, frames } = setup();
  const events = [];
  piano.on("key:visual", ({ midi, active }) => events.push([midi, active]));
  piano.on("pedal:change", ({ depth }) => events.push(["pedal", depth]));
  piano.press(60, 0.5, "touch:1");
  piano.press(64, 0.8, "touch:1");
  piano.setPedal(0.7, "demo");
  piano.release(60, "touch:1");
  assert.deepEqual(calls, [["on", 60, 0.5], ["on", 64, 0.8], ["pedal", 0.7], ["off", 60]]);
  assert.deepEqual(events, []);
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(events, [[60, true], [64, true], ["pedal", 0.7], [60, false]]);
  piano.release(64, "touch:1");
  assert.equal(frames.length, 1);
});
