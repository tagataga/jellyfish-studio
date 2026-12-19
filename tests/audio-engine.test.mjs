import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PianoAudioEngine,
  damperTimeConstant,
  layerCorrelation,
  lookupSampleLayer,
  measurePianoSample,
  resolveSampleMix,
  selectVoiceToSteal,
} from "../web/js/core/audio-engine.js";

const sample = (midi) => ({ midi, buffer: { midi } });

function recording(signal) {
  const pcm = Float32Array.from({ length: 300 }, (_, i) => signal(i));
  return { length: pcm.length, sampleRate: 1000, numberOfChannels: 1, getChannelData: () => pcm };
}

test("sample preparation keeps the hammer lead-in and bounds gain correction to six dB", () => {
  const soft = recording(i => i < 16 ? 0 : 0.0001);
  const loud = recording(() => 0.9);
  const quiet = measurePianoSample(soft, 60, "mf");
  assert.ok(Math.abs(quiet.offset - 0.013) < 1e-8);
  assert.equal(quiet.gain, 10 ** (6 / 20));
  assert.equal(measurePianoSample(loud, 60, "mf").offset, 0);
  assert.equal(measurePianoSample(loud, 60, "mf").gain, 10 ** (-6 / 20));
  assert.equal(measurePianoSample(soft, 27, "pp", 6).gain, 10 ** (12 / 20));
});

async function calibratedTriplet(t, blackAmplitude) {
  const samples = [60, 61, 62].map((midi, i) => ({
    name: ["C4", "C#4", "D4"][i], layer: "mf", url: String(midi),
  }));
  t.mock.method(globalThis, "fetch", async url => ({ ok: true, arrayBuffer: async () => Number(url) }));
  const context = {
    state: "running",
    async decodeAudioData(midi) {
      const delay = midi === 61 ? 36 : 3;
      const amplitude = [0.08, blackAmplitude, 0.125][midi - 60];
      const pcm = Float32Array.from({ length: 350 }, (_, i) =>
        i < delay ? 0 : amplitude * Math.cos(Math.PI * (i - delay) / 2));
      return { sampleRate: 1000, length: pcm.length, numberOfChannels: 1, getChannelData: () => pcm };
    },
  };
  const engine = new PianoAudioEngine({ context });
  engine.tier = "full";
  t.mock.method(engine, "ensureContext", () => context);
  await engine.loadLocalSamples(samples);
  return engine;
}

test("black-key calibration follows both white neighbors after lead-in, without changing shared samples", async t => {
  const engine = await calibratedTriplet(t, 0.05);
  const gains = new Map(engine.sampleLayerBanks.mf.map(({ midi, sampleGain }) => [midi, sampleGain]));
  const target = Math.sqrt(0.08 * gains.get(60) * 0.125 * gains.get(62));
  const correction = engine.blackKeyGains.get(61)[62];
  assert.ok(Math.abs(correction * 0.05 * gains.get(61) - target) < 0.001);
  for (const { midi, buffer, sampleGain } of engine.sampleLayerBanks.mf) {
    assert.equal(sampleGain, measurePianoSample(buffer, midi, "mf").gain);
  }
  assert.equal(engine.blackKeyGains.has(60), false);
  assert.equal(engine.blackKeyGains.has(62), false);
});

for (const [amplitude, limit] of [[0.001, 4], [0.9, -4]]) {
  test(`black-key correction is bounded at ${limit} dB even when sample trim saturates`, async t => {
    const engine = await calibratedTriplet(t, amplitude);
    const curve = engine.blackKeyGains.get(61);
    assert.ok(curve.every(gain => Math.abs(20 * Math.log10(gain) - limit) < 1e-5));
  });
}

test("crossfade analysis aligns transposed recordings and distinguishes inverted phase", () => {
  const base = recording(i => Math.cos(i * 0.09));
  const shifted = recording(i => -Math.cos((i - 10) * 0.18));
  assert.equal(layerCorrelation(base, 0, base, 0, 1), 1);
  assert.ok(layerCorrelation(base, 0, shifted, 0.01, 0.5) < -0.999);
  assert.equal(layerCorrelation(base, 0, recording(() => 0), 0, 1), 0);
});

test("a scheduled pedal release survives an intervening immediate press", () => {
  const context = { currentTime: 0 };
  const engine = new PianoAudioEngine({ context });
  engine.setPedalDepth(0, 0.12);
  context.currentTime = 0.06;
  engine.setPedalDepth(1);
  assert.equal(engine.sustainDown, true);
  context.currentTime = 0.12;
  assert.equal(engine.sustainDown, false);
});

test("sample lookup chooses the closest key and includes the three-semitone boundary", () => {
  const bank = [sample(57), sample(64)];
  assert.deepEqual(lookupSampleLayer(bank, 60), {
    buffer: bank[0].buffer,
    sampleGain: 1,
    playbackRate: 2 ** (3 / 12),
  });
  assert.deepEqual(lookupSampleLayer([sample(63), ...bank.slice(1)], 60), {
    buffer: { midi: 63 },
    sampleGain: 1,
    playbackRate: 2 ** (-3 / 12),
  });
  assert.equal(lookupSampleLayer([sample(56), sample(64)], 60), null);
  assert.equal(lookupSampleLayer([], 60), null);
  assert.equal(lookupSampleLayer(bank, 64, 442).playbackRate, 442 / 440);
});

test("velocity mix preserves the equal-power crossfade between nearby layers", () => {
  const banks = { pp: [sample(57)], mf: [sample(60)], ff: [sample(63)] };
  for (const [velocity, layers] of [[0.45, ["pp", "mf"]], [0.80, ["mf", "ff"]]]) {
    const { mix, isMultiLayer } = resolveSampleMix(banks, 60, velocity);
    assert.deepEqual(mix.map(({ layer }) => layer), layers);
    assert.equal(isMultiLayer, true);
    for (const { weight } of mix) assert.ok(Math.abs(weight - Math.SQRT1_2) < 1e-12);
  }
});

test("out-of-range layers leave the mix and a nearby layer covers a missing velocity tier", () => {
  const banks = { pp: [sample(56)], mf: [sample(60)], ff: [sample(64)] };
  for (const velocity of [0.3, 0.45, 0.8, 0.95]) {
    const { mix, isMultiLayer } = resolveSampleMix(banks, 60, velocity);
    assert.deepEqual(mix.map(({ layer, weight }) => ({ layer, weight })), [{ layer: "mf", weight: 1 }]);
    assert.equal(isMultiLayer, false);
  }
});

test("an empty or distant bank mix selects the synth fallback", () => {
  const banks = { pp: [sample(56)], mf: [], ff: [sample(64)] };
  assert.deepEqual(resolveSampleMix(banks, 60, 0.65), { mix: [], isMultiLayer: false });
});

test("damper time constants follow the half-pedal curve including its boundaries", () => {
  assert.equal(damperTimeConstant(0), 0.25);
  assert.equal(damperTimeConstant(0.15), 0.25);
  assert.ok(Math.abs(damperTimeConstant(0.45) - (0.25 + 7.75 * 0.5 ** 1.5)) < 1e-12);
  assert.equal(damperTimeConstant(0.75), 8);
  assert.equal(damperTimeConstant(1), Infinity);
});

test("voice stealing prefers the oldest same-key voice over released and quieter voices", () => {
  const older = { midi: 60, startAt: 1, keyUpAt: Infinity, energy: 0.9 };
  const retrigger = { midi: 60, startAt: 3, keyUpAt: Infinity, energy: 0.7 };
  const released = { midi: 57, startAt: 0, keyUpAt: 2, energy: 0.1 };
  const quiet = { midi: 64, startAt: 4, keyUpAt: Infinity, energy: 0.01 };
  assert.equal(selectVoiceToSteal([quiet, released, retrigger, older], 60, 5), older);
});

test("voice stealing chooses the oldest released voice regardless of its energy", () => {
  const older = { midi: 60, startAt: 1, keyUpAt: 4, energy: 0.9 };
  const younger = { midi: 61, startAt: 2, keyUpAt: 3, energy: 0.02 };
  const held = { midi: 64, startAt: 0, keyUpAt: 6, energy: 0.01 };
  assert.equal(selectVoiceToSteal([younger, held, older], 65, 5), older);
});

test("voice stealing uses estimated energy when all voices are held", () => {
  const louder = { midi: 60, startAt: 0, keyUpAt: Infinity, energy: 0.2 };
  const quieter = { midi: 61, startAt: 1, keyUpAt: Infinity, energy: 0.1 };
  assert.equal(selectVoiceToSteal([louder, quieter], 65, 2), quieter);
});
