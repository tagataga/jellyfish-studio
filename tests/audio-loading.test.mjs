import assert from "node:assert/strict";
import { test } from "node:test";
import { PianoAudioEngine, midiToNoteName, sampleTier, sampleWaves } from "../web/js/core/audio-engine.js";

const keys = Array.from({ length: 88 }, (_, i) => 21 + i);
const anchors = Array.from({ length: 30 }, (_, i) => 21 + 3 * i);
const manifest = ["pp", "ff", "mf"].flatMap((layer) =>
  (layer === "mf" ? keys : anchors).map((midi) => ({
    name: midiToNoteName(midi), layer, url: `${layer}/${midi}`,
  })));

test("lean tier follows touch-screen size or device memory", () => {
  const display = { width: 1280, height: 899 };
  assert.equal(sampleTier({ maxTouchPoints: 1 }, display), "lean");
  assert.equal(sampleTier({ maxTouchPoints: 1 }, { width: 900, height: 1200 }), "full");
  assert.equal(sampleTier({ maxTouchPoints: 0, deviceMemory: 4 }, display), "lean");
  assert.equal(sampleTier({ maxTouchPoints: 0, deviceMemory: 8 }, display), "full");
});

test("full bank extends mf coverage in both directions before filling semitones", () => {
  const remaining = sampleWaves(manifest, "full")[1].map(job => job.midi);
  const outer = anchors.filter(midi => midi < 48 || midi >= 84);
  assert.deepEqual(remaining.slice(0, 4).sort((a, b) => a - b), [42, 45, 84, 87]);
  assert.deepEqual(remaining.slice(0, outer.length).sort((a, b) => a - b), outer);
});

test("lean mf has exactly 30 minor-third anchors covering every key within one semitone", () => {
  const notes = sampleWaves(manifest, "lean").slice(0, 2).flat().map((job) => job.midi).sort((a, b) => a - b);
  assert.deepEqual(notes, anchors);
  for (const key of keys) assert.ok(Math.min(...notes.map((note) => Math.abs(note - key))) <= 1);
});

for (const tier of ["full", "lean"]) {
  test(`${tier} decodes central mf anchors, remaining mf, then pp/ff with at most four workers`, async (t) => {
    const first = anchors.filter((midi) => midi >= 48 && midi < 84);
    const mf = tier === "lean" ? anchors : keys;
    const expected = [
      first.map((midi) => `mf/${midi}`),
      mf.filter((midi) => !first.includes(midi)).map((midi) => `mf/${midi}`),
      manifest.filter((job) => job.layer !== "mf").map((job) => job.url),
    ];
    let inFlight = 0;
    let peak = 0;
    const finished = new Set();
    const orderingErrors = [];
    t.mock.method(globalThis, "fetch", async (url) => ({
      ok: true, arrayBuffer: async () => ({ url }),
    }));
    const context = {
      state: "running",
      async decodeAudioData({ url }) {
        const wave = expected.findIndex((urls) => urls.includes(url));
        if (wave < 0 || expected.slice(0, wave).flat().some((prior) => !finished.has(prior))) {
          orderingErrors.push(url);
        }
        peak = Math.max(peak, ++inFlight);
        await new Promise((resolve) => setImmediate(resolve));
        finished.add(url);
        inFlight--;
        return { sampleRate: 44100, length: 128, numberOfChannels: 2, getChannelData: () => new Float32Array(128).fill(0.05) };
      },
    };
    const engine = new PianoAudioEngine({ context });
    engine.tier = tier;
    t.mock.method(engine, "ensureContext", () => context);
    const statuses = [];
    engine.addEventListener("audio:status", ({ detail }) => statuses.push(detail));
    const total = expected.flat().length;
    assert.equal(await engine.loadLocalSamples(manifest), total);
    assert.equal(finished.size, total);
    assert.deepEqual(orderingErrors, []);
    assert.ok(peak > 0 && peak <= 4, `peak ${peak}`);
    assert.equal(statuses[0].readyRatio, 0);
    assert.deepEqual(statuses.at(-1), {
      state: "running", loaded: { pp: 30, mf: mf.length, ff: 30 }, total, readyRatio: 1, tier,
    });
  });
}
