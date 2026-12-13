import assert from "node:assert/strict";
import test from "node:test";
import { BeatClock, DEFAULT_CLOCK, parseMeter } from "../web/js/core/metronome.js";
import { buildMidiBytes } from "../web/js/ui/export-utils.js";
import { parseMidiArrayBuffer } from "../web/js/core/demo-repertoire.js";

test("meter accepts binary denominators, explicit groups and asymmetric subdivisions", () => {
  for (const meter of ["2/4", "3/4", "5/8", "11/16", "13/8", "9/16", "32/32", "1/1"]) {
    assert.ok(parseMeter(meter));
  }
  for (const meter of ["0/8", "2+0/8", "1+32/4", "5/7", "3/64", "3//8", "-2/2", ""]) {
    assert.equal(parseMeter(meter), null);
  }
  assert.deepEqual(parseMeter("4/4").accents, [2,0,1,0]);
  assert.deepEqual(parseMeter("6/8").accents, [2,0,0,1,0,0]);
  assert.deepEqual(parseMeter("2+2+3/8").accents, [2,0,1,0,1,0,0]);
  assert.deepEqual(parseMeter("3+2/8").accents, [2,0,0,1,0]);
});

test("schedule against audio time, retain silent pulses and skip stale beats", () => {
  const gain = { setTargetAtTime(value) { this.value = value; } };
  const ctx = { currentTime: 10, createGain: () => ({ connect() {}, gain }) };
  const pulses = [], starts = [];
  const clock = new BeatClock(ctx, {}, accent => pulses.push(accent));
  clock.click = (at, accent) => starts.push([Math.round(at * 1000), accent]);
  clock.configure({ bpm: 120, meter: "6/8", volume: 0 });
  assert.equal(gain.value, 0);
  for (let i = 0; i <= 80; i++) {
    ctx.currentTime = 10 + i / 50;
    clock.fill();
  }
  assert.deepEqual(starts, [[10035,2],[10285,0],[10535,0],[10785,1],[11035,0],[11285,0],[11535,2]]);
  assert.deepEqual(pulses, [2,0,0,1,0,0,2]);
  clock.configure({ ...DEFAULT_CLOCK, bpm: 90 });
  ctx.currentTime += 60;
  clock.fill();
  assert.ok(starts.length <= 8);
  assert.ok(starts.at(-1)[0] >= ctx.currentTime * 1000 || starts.length === 7);
});

test("SMF round trip preserves velocity, CC64, timing and real tempo metadata", () => {
  const log = [
    { type: "noteon", t: 200, midi: 61, velocity: 96 / 127 },
    { type: "noteon", t: 200, midi: 62, velocity: 57 / 127 },
    { type: "pedal", t: 325, down: true },
    { type: "noteoff", t: 450, midi: 61 },
    { type: "noteoff", t: 700, midi: 62 },
    { type: "pedal", t: 1450, down: false },
  ];
  const bytes = buildMidiBytes(log, "Test", { bpm: 96, meter: "2+2+3/8" });
  const hex = Buffer.from(bytes).toString("hex");
  assert.ok(hex.includes("ff5103098968"));
  assert.ok(hex.includes("ff580407031808"));
  const { events, durationMs } = parseMidiArrayBuffer(bytes.buffer);
  assert.equal(durationMs, 1250);
  assert.equal(events.length, log.length);
  for (const [i, event] of events.entries()) {
    const { t, ...expected } = log[i];
    assert.equal(event.ms, t - 200);
    for (const [k, v] of Object.entries(expected)) assert.equal(event[k], v);
  }
});
