import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const origin = "http://audio-probe.test";
const browser = await chromium.launch({ timeout: 15000 });
try {
  const page = await browser.newPage();
  await page.route(`${origin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/") {
      await route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Audio probe</title>" });
      return;
    }
    const path = fileURLToPath(new URL(`../web${pathname}`, import.meta.url));
    await route.fulfill({ path });
  });
  await page.goto(origin);

  const results = await page.evaluate(async () => {
    const { AudioEngine, midiToNoteName, sampleWaves, VELOCITY_TIERS } = await import("/js/core/audio-engine.js");
    const manifestResponse = await fetch("/assets/samples/v3-iowa-clean/manifest.json");
    if (!manifestResponse.ok) throw new Error(`采样清单加载失败：HTTP ${manifestResponse.status}`);
    const manifest = await manifestResponse.json();
    const rate = 44100;
    // 两级压缩器各有约 6 ms 前瞻，取输出中对应音频事件的窗口。
    const outputDelay = 0.012;
    const makeContext = (seconds, sampleRate = rate) => new OfflineAudioContext(2, sampleRate * seconds, sampleRate);

    async function loadEngine(context, samples, tier = "full") {
      const engine = new AudioEngine({ context });
      engine.tier = tier;
      const loaded = await engine.loadLocalSamples(samples);
      const expected = tier === "full" ? samples.length : sampleWaves(samples, tier).flat().length;
      if (loaded !== expected) throw new Error(`采样加载 ${loaded}/${expected}`);
      return engine;
    }

    function channels(buffer) {
      return [buffer.getChannelData(0), buffer.getChannelData(1)];
    }

    function rms(pcm, start, end, sampleRate = rate) {
      const first = Math.round(start * sampleRate);
      const last = Math.round(end * sampleRate);
      let sum = 0;
      for (const channel of pcm) {
        for (let i = first; i < last; i++) sum += channel[i] ** 2;
      }
      return Math.sqrt(sum / ((last - first) * pcm.length));
    }

    async function keyboardLevels(sampleRate, velocities, first = 21, last = 108) {
      const rows = [];
      const samples = manifest.filter(s => s.midi >= first - 3 && s.midi <= last + 3);
      // 两级压缩器从冷启动恢复到静音稳态后再触键，避免起始增益包络扭曲短音的相对电平。
      const at = 1;
      const start = at + outputDelay;
      for (const tier of ["full", "lean"]) {
        const bank = await loadEngine(makeContext(1, sampleRate), samples, tier);
        for (const velocity of velocities) {
          const keys = [];
          for (let midi = first; midi <= last; midi++) {
            // 仅共享解码结果。逐音重建输出链，隔离无制音器高音、混响尾音与压缩器释放。
            const name = midiToNoteName(midi);
            const measureDecay = midi >= 49 && midi <= 82 && name.includes("#");
            const context = makeContext(at + (measureDecay ? 0.67 : 0.32), sampleRate);
            const engine = new AudioEngine({ context });
            engine.tier = tier;
            engine.sampleLayerBanks = bank.sampleLayerBanks;
            engine.sampleSettings = bank.sampleSettings;
            engine.keyLevels = bank.keyLevels;
            engine.samplesLoaded = bank.samplesLoaded;
            engine.setSpace("dry");
            engine.noteOn(midi, velocity, at);
            const pcm = channels(await context.startRendering());
            const db = 20 * Math.log10(rms(pcm, start, start + 0.3, sampleRate));
            let peak = 0;
            for (const channel of pcm) {
              for (let i = Math.round(start * sampleRate); i < Math.round((start + 0.3) * sampleRate); i++) {
                peak = Math.max(peak, Math.abs(channel[i]));
              }
            }
            const sustainDb = measureDecay ? 20 * Math.log10(rms(pcm, start + 0.3, start + 0.65, sampleRate)) : null;
            keys.push({ midi, name, db, peak, sustainDb });
          }
          rows.push({ tier, velocity, keys });
        }
      }
      return rows;
    }

    async function softTails() {
      const samples = manifest.filter(row => row.layer === "pp");
      const context = makeContext(samples.length);
      const engine = await loadEngine(context, samples);
      // 直接检查解码后的弱奏采样，避开混响和压缩器。串联高通以隔离尾部嘶声。
      const high = context.createBiquadFilter();
      const second = context.createBiquadFilter();
      for (const filter of [high, second]) {
        filter.type = "highpass";
        filter.frequency.value = 7000;
        filter.Q.value = -3;
      }
      high.connect(second).connect(context.destination);
      samples.forEach(({ midi }, i) => {
        const source = context.createBufferSource();
        source.buffer = engine.sampleLayers.pp.get(midi);
        source.connect(high);
        source.start(i, 3, 1);
      });
      const pcm = channels(await context.startRendering());
      return samples.map(({ name }, i) => ({
        name, db: 20 * Math.log10(rms(pcm, i + 0.05, i + 1)),
      }));
    }

    async function fastPassage() {
      const context = makeContext(6);
      const engine = await loadEngine(context, manifest);
      const releaseTimes = [];
      const seen = new Set();
      engine.setPedalDepth(1, 0);
      for (let i = 0; i < 30; i++) {
        const midi = 48 + (i * 7) % 24;
        const at = 0.1 + i * 0.06;
        engine.noteOn(midi, i % 2 === 0 ? 0.3 : 0.95, at);
        if (seen.has(midi)) releaseTimes.push(at);
        seen.add(midi);
        engine.noteOff(midi, at + 0.045);
        releaseTimes.push(at + 0.045);
      }
      engine.setPedalDepth(0, 1.95);
      releaseTimes.push(1.95);

      const pcm = channels(await context.startRendering());
      let peak = 0;
      for (const channel of pcm) {
        for (const value of channel) peak = Math.max(peak, Math.abs(value));
      }

      let worstClick = { ratio: 0, time: 0 };
      for (const time of releaseTimes) {
        const start = time + outputDelay - 0.005;
        const end = time + outputDelay + 0.005;
        const first = Math.round(start * rate);
        const last = Math.round(end * rate);
        for (const channel of pcm) {
          let difference = 0;
          for (let i = first + 1; i < last; i++) {
            difference = Math.max(difference, Math.abs(channel[i] - channel[i - 1]));
          }
          const ratio = difference === 0 ? 0 : difference / rms([channel], start, end);
          if (ratio > worstClick.ratio) worstClick = { ratio, time };
        }
      }
      return { peak, worstClick, windows: releaseTimes.length };
    }

    async function fullChords(sampleRate, keys) {
      const context = makeContext(5, sampleRate);
      const engine = await loadEngine(context, manifest);
      engine.setSpace("hall");
      engine.setVolume(1);
      engine.setPedalDepth(1, 0);
      for (let i = 0; i < 10; i++) {
        const at = 0.1 + 0.26 * i;
        for (const key of keys) {
          const midi = key + i % 4;
          engine.noteOn(midi, 1, at);
          engine.noteOff(midi, at + 0.18);
        }
      }
      let peak = 0;
      for (const channel of channels(await context.startRendering())) {
        for (const value of channel) peak = Math.max(peak, Math.abs(value));
      }
      return { sampleRate, peak, top: midiToNoteName(keys.at(-1)) };
    }

    async function dynamics() {
      const notes = [48, 60, 68, 72, 80];
      const velocities = [0.24, 0.36, 0.45, 0.54, 0.72, 0.80, 0.88, 1];
      const context = makeContext(notes.length * velocities.length * 0.5);
      const engine = await loadEngine(context, manifest.filter(sample =>
        notes.some(midi => Math.abs(sample.midi - midi) <= 3)));
      engine.setSpace("dry");
      const times = notes.map((midi, i) => velocities.map((velocity, j) => {
        const at = (i * velocities.length + j) * 0.5;
        engine.noteOn(midi, velocity, at);
        engine.noteOff(midi, at + 0.23);
        return at;
      }));
      const pcm = channels(await context.startRendering());
      return times.map((row, i) => ({
        midi: notes[i],
        levels: row.map(at => 20 * Math.log10(rms(pcm, at + 0.02, at + 0.22))),
      }));
    }

    async function halfPedal(depth) {
      const midi = 60;
      const seconds = 16;
      const context = makeContext(seconds);
      const nearMiddleC = manifest.filter((sample) => Math.abs(sample.midi - midi) <= 3);
      const engine = await loadEngine(context, nearMiddleC);
      const start = 0.1;
      const release = start + 0.5;
      engine.setPedalDepth(depth, 0);
      engine.noteOn(midi, 0.60, start);
      engine.noteOff(midi, release);

      const pcm = channels(await context.startRendering());
      const alignedRelease = release + outputDelay;
      const window = 0.05;
      const reference = rms(pcm, alignedRelease - window, alignedRelease);
      const threshold = reference * 0.01;
      // 用最后一个越过阈值的窗口，避免把弦振拍频的短暂低谷当成衰减终点。
      let decay = 0;
      let settled = false;
      for (let end = seconds; end >= alignedRelease + window; end -= window) {
        if (rms(pcm, end - window, end) >= threshold) {
          decay = end - alignedRelease;
          break;
        }
        settled = true;
      }
      return { depth, reference, decay, settled };
    }

    async function partialBank() {
      const context = makeContext(2);
      const sources = [];
      let oscillatorCount = 0;
      const makeSource = context.createBufferSource.bind(context);
      const makeOscillator = context.createOscillator.bind(context);
      context.createBufferSource = () => {
        const source = makeSource();
        sources.push(source);
        return source;
      };
      context.createOscillator = () => {
        oscillatorCount++;
        return makeOscillator();
      };
      // 低音端只留邻键，高音端整段缺失，同时覆盖邻键变调和合成回退。
      const partial = manifest.filter(({ midi }) => midi >= 23)
        .sort((a, b) => a.midi - b.midi)
        .slice(0, Math.floor(manifest.length / 2));
      const engine = await loadEngine(context, partial);
      const keys = [];
      for (const [midi, at] of [[21, 0.1], [108, 0.9]]) {
        const first = sources.length;
        const priorOscillators = oscillatorCount;
        engine.noteOn(midi, 0.6, at);
        keys.push({
          midi, at,
          rates: sources.slice(first).map((source) => source.playbackRate.value),
          oscillators: oscillatorCount - priorOscillators,
        });
        engine.noteOff(midi, at + 0.3);
      }
      const pcm = channels(await context.startRendering());
      return {
        loaded: partial.length,
        keys: keys.map((key) => ({ ...key, rms: rms(pcm, key.at + 0.03, key.at + 0.08) })),
      };
    }

    const fast = await fastPassage();
    const pedal = [];
    for (const depth of [0, 0.45, 1]) pedal.push(await halfPedal(depth));
    const chords = [];
    for (const sampleRate of [44100, 48000]) {
      chords.push(await fullChords(sampleRate, [36, 43, 48, 52, 55, 60, 64, 67, 72, 76]));
      chords.push(await fullChords(sampleRate, [55, 60, 64, 67, 72, 76, 79, 84, 88, 91]));
    }
    // 48 kHz 下 A5 附近的 pp / mf 起音接近反相，细扫交界，避免加力反而更轻。
    const transition = await keyboardLevels(48000, [0.42, 0.43, 0.44, 0.45], 80, 82);
    const levels = await keyboardLevels(rate, [0.30, VELOCITY_TIERS.ppMax, 0.62, VELOCITY_TIERS.ffMin, 0.92]);
    return { fast, pedal, partial: await partialBank(), dynamics: await dynamics(), chords,
      tails: await softTails(), levels, transition };
  });

  const { fast, pedal, partial } = results;
  assert.equal(results.tails.length, 28);
  console.log(`弱奏尾段 7 kHz 高通后最高电平 ${Math.max(...results.tails.map(t => t.db)).toFixed(1)} dBFS`);
  for (const { name, db } of results.tails) {
    assert.ok(db < -96, `${name} 弱奏尾段高频噪声过大 (${db.toFixed(1)} dBFS)`);
  }
  for (const { sampleRate, peak, top } of results.chords) {
    console.log(`${sampleRate} Hz 满音量连续十音和弦（首组最高音 ${top}）峰值 ${peak.toFixed(6)}`);
    assert.ok(peak > 0 && peak <= 1, "满音量强奏不得削波");
  }
  for (const { midi, levels } of results.dynamics) {
    console.log(`MIDI ${midi} 力度响应 dBFS: ${levels.map(db => db.toFixed(1)).join(" ")}`);
    assert.ok(levels.every((db, i) => Number.isFinite(db) && (!i || db > levels[i - 1])),
      `MIDI ${midi} 加力时响度应逐级上升`);
  }
  const ratios = pedal.slice(1).map(({ decay }, index) => decay / pedal[index].decay);
  console.log(`快弹峰值 ${fast.peak.toFixed(6)}，${fast.windows} 个事件窗口最大差分/RMS ${fast.worstClick.ratio.toFixed(3)}（${fast.worstClick.time.toFixed(3)} s）`);
  console.log(`踏板 -40 dB 衰减 ${pedal.map(({ depth, decay }) => `d=${depth}: ${decay.toFixed(3)} s`).join("，")}，相邻倍率 ${ratios.map((ratio) => ratio.toFixed(3)).join(" / ")}`);
  console.log(`半量采样 ${partial.loaded} 条，${partial.keys.map(({ midi, rates, oscillators, rms }) => `${midi === 21 ? "A0" : "C8"}: rate=[${rates.map((rate) => rate.toFixed(6)).join(", ")}], 振荡器=${oscillators}, RMS=${rms.toFixed(6)}`).join("；")}`);

  assert.ok(fast.peak > 0 && fast.peak <= 1, "快弹峰值须处于 (0, 1.0]");
  assert.ok(fast.worstClick.ratio <= 8, "释放与淘汰的样本差分不得超过局部 RMS 的 8 倍");
  assert.ok(pedal.every(({ reference, decay, settled }) => reference > 0 && decay > 0 && settled),
    "三档踏板都须测得从有效参考电平衰减 40 dB 的时间");
  assert.ok(ratios.every((ratio) => ratio >= 1.5), "踏板衰减时间须严格递增且相邻倍率 ≥ 1.5");
  const [a0, c8] = partial.keys;
  assert.ok(a0.rms > 0 && a0.rates.length > 0 && a0.oscillators === 0 && c8.rms > 0 && c8.oscillators > 0,
    "半量采样时 A0 须使用邻键采样，C8 须使用合成回退");
  const minRate = Math.fround(2 ** (-3 / 12));
  const maxRate = Math.fround(2 ** (3 / 12));
  assert.ok(partial.keys.flatMap(({ rates }) => rates).every((rate) => rate >= minRate && rate <= maxRate),
    "采样变调须在 ±3 个半音内");

  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const lastLevel = new Map();
  for (const { tier, velocity, keys } of results.transition) {
    for (const { name, db } of keys) {
      const id = `${tier} ${name}`;
      assert.ok(db > (lastLevel.get(id) ?? -Infinity), `48 kHz ${id} v=${velocity} 交叉淡化时须逐级变响`);
      lastLevel.set(id, db);
    }
  }
  const failures = [];
  const previous = new Map();
  function meanOctaveGap(black, first) {
    const upper = black.filter(key => key.midi >= first && key.midi < first + 12);
    assert.equal(upper.length, 5);
    return mean(upper.map(key => {
      const lower = black.find(other => other.midi === key.midi - 12);
      assert.ok(Number.isFinite(key.sustainDb) && Number.isFinite(lower.sustainDb));
      return key.sustainDb - lower.sustainDb;
    }));
  }
  if (process.argv.includes("--details")) console.log("tier,velocity,midi,note,rms_dbfs,peak,neighbor_delta_db");
  for (const { tier, velocity, keys } of results.levels) {
    const black = keys.filter(key => key.name.includes("#"));
    const white = keys.filter(key => !key.name.includes("#"));
    assert.equal(white.length, 52);
    assert.equal(black.length, 36);
    assert.ok(keys.every(key => Number.isFinite(key.db) && key.peak > 0 && key.peak <= 1),
      `${tier} v=${velocity} 每键须有有效电平且不削波`);
    // 分开比较 300–650 ms，避免琴槌起音掩盖按住后同名黑键的八度落差。
    const mid = meanOctaveGap(black, 60), upperMid = meanOctaveGap(black, 72);
    console.log(`${tier} v=${velocity} 黑键延音八度差 C4/C3 ${mid.toFixed(2)} dB，C5/C4 ${upperMid.toFixed(2)} dB`);
    assert.ok(Math.abs(mid) <= 3 && Math.abs(upperMid) <= 4, `${tier} v=${velocity} 中音区黑键延音八度落差过大`);
    // 相邻键平滑仍可能掩盖整段音区过轻。用中等力度下的 C5 作参照。
    if (velocity === 0.62) {
      const [c5, c6, c7] = [72, 84, 96].map(midi => keys[midi - 21].db);
      assert.ok(c5 > c6 && c6 > c7 && c5 - c6 < 2.2 && c5 - c7 < 5.8,
        `${tier} 中等力度 C5 / C6 / C7 电平失衡：${[c5, c6, c7].map(db => db.toFixed(2))} dBFS`);
    }
    let maxStep = 0;
    for (const key of keys) {
      const i = key.midi - 21;
      if (i > 0) {
        const step = Math.abs(key.db - keys[i - 1].db);
        maxStep = Math.max(maxStep, step);
        if (step > 1.75) failures.push(`${tier} v=${velocity} ${keys[i - 1].name}–${key.name} 相差 ${step.toFixed(3)} dB`);
      }
      if (key.name.includes("#")) key.delta = key.db - (keys[i - 1].db + keys[i + 1].db) / 2;
      const id = `${tier} ${key.name}`;
      if (previous.has(id) && key.db - previous.get(id) < 0.75) failures.push(`${id} v=${velocity} 加力时电平增幅不足 0.75 dB`);
      previous.set(id, key.db);
    }
    if (process.argv.includes("--details")) {
      for (const { midi, name, db, peak, delta } of keys) {
        console.log([tier, velocity, midi, name, db, peak, delta].join(","));
      }
    }
    const blackDb = mean(black.map(key => key.db));
    const whiteDb = mean(white.map(key => key.db));
    const bias = blackDb - whiteDb;
    const local = mean(black.map(key => key.delta));
    black.sort((a, b) => a.delta - b.delta);
    const describe = key => `${key.name}(${key.midi}) ${key.delta.toFixed(3)}`;
    console.log(`${tier} v=${velocity} 最大半音差 ${maxStep.toFixed(3)} dB，黑/白 ${blackDb.toFixed(3)}/${whiteDb.toFixed(3)} dBFS，黑−白 ${bias.toFixed(3)} dB，` +
      `邻差均值 ${local.toFixed(3)} dB，最低三键 ${black.slice(0, 3).map(describe).join(", ")}，最高 ${describe(black.at(-1))} dB`);
    if (Math.abs(bias) > 0.5 || Math.abs(local) > 0.5 || black.some(key => Math.abs(key.delta) > 1.5)) {
      failures.push(`${tier} v=${velocity}`);
    }
  }
  assert.deepEqual(failures, [], "全键加力须有增幅，相邻半音差 ≤ 1.75 dB，黑键相对左右白键均值偏差 ≤ 0.5 dB，单键偏差 ≤ 1.5 dB");
} finally {
  await browser.close();
}
