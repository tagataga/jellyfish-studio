import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMidiArrayBuffer } from "../web/js/core/demo-repertoire.js";

function smf(track) {
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0];
  const length = track.length;
  return Uint8Array.from([...header, 0x4d, 0x54, 0x72, 0x6b,
    length >>> 24, length >>> 16 & 255, length >>> 8 & 255, length & 255, ...track]).buffer;
}
const end = [0, 0xff, 0x2f, 0];
test("the canonical MIDI parser is exported and the old entry was retired", async () => {
  assert.equal(typeof parseMidiArrayBuffer, "function");
  await assert.rejects(import("../web/js/demo-repertoire.js"), { code: "ERR_MODULE_NOT_FOUND" });
});
test("CC64 retains all continuous values including half pedal", () => {
  const events = [0, 32, 64, 127].flatMap(value => [0, 0xb0, 64, value]);
  const result = parseMidiArrayBuffer(smf([...events, ...end]));
  assert.deepEqual(result.events.map(({ type, depth, down }) => [type, depth, down]), [
    ["pedal", 0, false], ["pedal", 32 / 127, false], ["pedal", 64 / 127, true], ["pedal", 1, true],
  ]);
});
test("zero velocity is note-off with or without running status", () => {
  const result = parseMidiArrayBuffer(smf([
    0, 0x90, 60, 90,
    12, 0x90, 60, 0,
    0, 0x90, 62, 90,
    12, 62, 0,
    ...end,
  ]));
  assert.deepEqual(result.events.map(({ type, midi }) => [type, midi]), [
    ["noteon", 60], ["noteoff", 60], ["noteon", 62], ["noteoff", 62],
  ]);
  assert.equal(result.durationMs, 25);
});
