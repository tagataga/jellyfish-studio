import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PianoAudioEngine,
  damperTimeConstant,
  layerCorrelation,
  lookupSampleLayer,
  measurePianoSample,
  resolveSampleMix,
  sampleBalance,
  selectVoiceToSteal,
  stringMode,
  VOICING_VELOCITIES,
  voicingGains,
} from "../web/js/core/audio-engine.js";

const sample = (midi) => ({ midi, buffer: { midi } });

test("hybrid voicing covers 88 keys in both banks and interpolates in decibels", () => {
  const grid = VOICING_VELOCITIES;
  assert.equal(grid.length, 9);
  assert.ok(grid.every((v, i) => v > (grid[i - 1] ?? 0) && v < 1));
  for (const tier of ["full", "lean"]) {
    for (let midi = 21; midi <= 108; midi++) {
      const gains = v => voicingGains(tier, midi, v);
      assert.deepEqual(gains(0), gains(grid[0]));
      assert.deepEqual(gains(1), gains(grid.at(-1)));
      for (let i = 1; i < grid.length; i++) {
        const a = gains(grid[i - 1]), b = gains(grid[i]);
        const mid = gains((grid[i - 1] + grid[i]) / 2);
        for (let stage = 0; stage < 3; stage++) {
          assert.ok(Math.abs(20 * Math.log10(a[stage])) < 4);
          assert.ok(Math.abs(20 * Math.log10(b[stage])) < 4);
          assert.ok(Math.abs(mid[stage] ** 2 - a[stage] * b[stage]) < 1e-10);
        }
      }
    }
  }
  assert.notDeepEqual(voicingGains("full", 87, 0.62), voicingGains("lean", 87, 0.62));
});

test("resonance follows tuning, decays faster in the treble and stays below direct sound", () => {
  let previous = Infinity;
  for (let midi = 21; midi <= 108; midi++) {
    const { frequency, q, gain } = stringMode(midi, 440, 1);
    const decay = q / (Math.PI * frequency);
    assert.ok(decay > 0.04 && decay < previous);
    assert.ok(Math.abs(stringMode(midi, 442, 1).frequency / frequency - 442 / 440) < 1e-10);
    assert.ok(stringMode(midi, 440, 0.25).gain < gain && gain < 0.2);
    previous = decay;
  }
});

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

function correction(engine, midi, velocity) {
  const { mix } = resolveSampleMix(engine.sampleLayerBanks, midi, velocity);
  return sampleBalance(engine.keyLevels.get(midi), mix, velocity, 1);
}

test("black and white keys agree after different lead-ins, without changing shared samples", async t => {
  const engine = await calibratedTriplet(t, 0.05);
  const [left, black, right] = engine.sampleLayerBanks.mf.map(({ midi, sampleGain }, i) =>
    [0.08, 0.05, 0.125][i] * sampleGain * correction(engine, midi, 0.62));
  assert.ok(Math.abs(black - Math.sqrt(left * right)) < 0.001);
  // 高通截止频率随音高变化，比较经过滤波的两个白键。
  const rms = midi => Math.sqrt(engine.keyLevels.get(midi).power.mf) * correction(engine, midi, 0.62);
  assert.ok(Math.abs(rms(60) - rms(62)) < 1e-7);
  for (const { midi, buffer, sampleGain } of engine.sampleLayerBanks.mf) {
    assert.equal(sampleGain, measurePianoSample(buffer, midi, "mf").gain);
  }
  assert.notEqual(correction(engine, 60, 0.62), correction(engine, 62, 0.62));
  assert.equal(engine.keyLevels.has(56), false);
});

for (const [amplitude, limit] of [[0.001, 4], [0.9, -4]]) {
  test(`black-key correction is bounded at ${limit} dB even when sample trim saturates`, async t => {
    const engine = await calibratedTriplet(t, amplitude);
    for (let i = 0; i <= 100; i++) {
      assert.ok(Math.abs(20 * Math.log10(correction(engine, 61, i / 100)) - limit) < 1e-5);
    }
  });
}

test("velocity stays continuous across correlated and cancelling layer transitions", () => {
  const banks = { pp: [sample(60)], mf: [sample(60)], ff: [sample(60)] };
  const power = { pp: (0.13 / 12.5) ** 2, mf: (0.15 / 2.35) ** 2, ff: (0.18 / 3.45) ** 2 };
  const cross = { pp: -0.6 * Math.sqrt(power.pp * power.mf), ff: 0.7 * Math.sqrt(power.mf * power.ff) };
  const stats = { power, cross, targetDb: 20 * Math.log10(0.15) };
  let previous = -Infinity;
  for (let i = 300; i <= 950; i++) {
    const v = i / 1000;
    const { mix } = resolveSampleMix(banks, 60, v);
    const [a, b = 0] = mix.map(p => p.weight * p.calibration * Math.sqrt(power[p.layer]));
    const rho = v < 0.6 ? -0.6 : 0.7;
    const factor = mix.length === 2 ? 1 + 2 * rho * mix[0].weight * mix[1].weight : 1;
    const gain = sampleBalance(stats, mix, v, factor);
    const rms = Math.sqrt((a ** 2 + b ** 2 + 2 * a * b * rho) / factor) * gain * v ** 1.12;
    const db = 20 * Math.log10(rms);
    assert.ok(db > previous && (i === 300 || db - previous < 0.04), `v=${v}: ${previous} -> ${db}`);
    previous = db;
  }
});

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

function liveSamples(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const starts = [];
  const node = () => ({ connect(next) { return next; }, disconnect() {} });
  const param = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const ctx = {
    currentTime: 1, sampleRate: 48000, state: "running",
    createBuffer: () => ({ duration: 0 }),
    createBufferSource: () => ({
      ...node(), playbackRate: {},
      stop() {},
      start(at, offset) {
        assert(!starts.some(hit => hit.node === this), "sources must be single-use");
        starts.push({ node: this, at, offset });
      },
    }),
    createOscillator: () => ({ ...node(), frequency: param(), detune: param(),
      start(at) { starts.push({ node: this, at }); }, stop() {} }),
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), frequency: param(), Q: {}, gain: {} }),
    createStereoPanner: () => ({ ...node(), pan: {} }),
    async suspend() { this.state = "suspended"; },
  };
  const engine = new PianoAudioEngine({ context: ctx });
  t.mock.method(engine, "ensureRunning", () => ctx);
  engine.noiseBuffer = { duration: .06 };
  engine.samplesLoaded = true;
  for (const layer of ["mf", "ff"]) {
    for (let midi = 40; midi <= 80; midi++) {
      const buffer = { duration: 2 };
      engine.sampleSettings.set(buffer, { offset: .01, correlations: new WeakMap() });
      engine.sampleLayerBanks[layer].push({ midi, buffer, sampleGain: 1 });
    }
  }
  engine.enterPerformance();
  t.mock.timers.tick(50);
  return { engine, starts, ctx };
}

test("prepared graphs are silent, handle single and blended notes, and fall back synchronously", t => {
  const { engine, starts, ctx } = liveSamples(t);
  assert.equal(starts.length, 1); // Only the existing unlock pulse.
  assert.equal(engine.activeVoices.size, 0);
  const create = t.mock.method(ctx, "createBufferSource");
  engine.setTuning(442);
  for (let i = 0; i < 20; i++) engine.noteOn(40 + i, i % 2 ? .8 : .62);
  assert.equal(create.mock.callCount(), 0);
  assert.equal(starts.length, 31);
  for (const { node, at, offset } of starts.slice(1)) {
    assert.equal(at, 1);
    assert.equal(offset, .01);
    assert.equal(node.playbackRate.value, 442 / 440);
  }
  engine.noteOn(60, .8);
  assert.equal(starts.length, 33);
  assert.equal(create.mock.callCount(), 2);
  t.mock.timers.tick(50);
  const filled = create.mock.callCount();
  assert.equal(filled, 42);
  engine.noteOn(61, .62);
  assert.equal(create.mock.callCount(), filled);
  assert.equal(starts.length, 34);
  for (const { node } of starts.slice(1)) node.onended();
  assert.equal(engine.activeVoices.size, 0);
});

test("playback and custom samples bypass the reserve, and background pauses replenishment", t => {
  const { engine, starts, ctx } = liveSamples(t);
  const create = t.mock.method(ctx, "createBufferSource");
  engine.noteOn(60, .62, 2, "demo");
  assert.equal(starts.at(-1).at, 2);
  engine.setProfile("custom_samples");
  engine.noteOn(61, .8);
  assert.equal(create.mock.callCount(), 3);
  engine.setProfile("steinway_grand");
  engine.noteOn(62, .8);
  assert.equal(create.mock.callCount(), 3);
  for (const { node } of starts.slice(1)) node.onended();
  engine.suspendForBackground();
  t.mock.timers.tick(50);
  assert.equal(create.mock.callCount(), 3);
  engine.resumeFromBackground();
  t.mock.timers.tick(50);
  assert.equal(create.mock.callCount(), 5);
});

test("unloaded keys use silent fallback graphs with the original partials and hammer", t => {
  const { engine, starts, ctx } = liveSamples(t);
  const create = t.mock.method(ctx, "createOscillator");
  engine.noteOn(93, .75);
  engine.noteOn(108, .75);
  assert.equal(create.mock.callCount(), 0);
  assert.deepEqual(starts.slice(1).map(({ node }) => node.type ?? "hammer"), [
    "triangle", "sine", "sine", "sine", "hammer",
    "triangle", "sine", "sine", "hammer",
  ]);
  for (const { node, at } of starts.slice(1)) {
    assert.equal(at, 1);
    if (!node.type) assert.equal(node.buffer, engine.noiseBuffer);
    node.onended();
  }
  assert.equal(engine.activeVoices.size, 0);
  t.mock.timers.tick(50);
  assert.equal(create.mock.callCount(), 8);
});
