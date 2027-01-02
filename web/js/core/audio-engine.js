/**
 * 增强型 Web Audio 钢琴音频引擎
 * - 多谐波微失谐弦振 + 琴槌击弦瞬态噪声 + 琴体共振与小厅卷积混响
 * - 连续半踏板与重新踩踏抓音
 * - 预留本地真实采样包（web/assets/samples/）自动探测与热插拔
 */

const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export const VELOCITY_TIERS = Object.freeze({ ppMax: 0.45, ffMin: 0.80 });
export const PEDAL_ZONES = Object.freeze({ damp: 0.15, free: 0.75 });

const VOICE_STEAL_FADE = 0.025;
const MIN_FADE = 0.015;
const OPEN_DAMPER_CUTOFF = 18500;
const SAMPLE_WINDOW = 0.3;
const RUMBLE_Q = -3;
const READY_VOICES = 20; // Ten simultaneous touches, each straddling two keys.
const READY_FALLBACKS = 4; // A chord outside the progressively decoded sample range.
const rumbleCutoff = (midi, tuningA4) => midiToFreq(midi, tuningA4) * 0.5;
const samplePan = midi => ((midi - 21) / 87 - 0.5) * 0.42;

// 音区补偿独立于每键 ±4 dB 的录音校正，避免较弱的采样先碰到上限。
// 从 E5 平滑抬升，E6 到 C7 保持最大补偿，再到 C8 回归原曲线。
function sampleRegisterGain(midi, velocity) {
  const base = 1 + Math.max(0, (midi - 21) / 87 - 0.72) * 0.75;
  const t = Math.max(0, Math.min(1, (midi - 76) / 12, (108 - midi) / 12));
  if (t === 0) return base;
  // 中弱奏最多 +2.5 dB，进入 ff 前逐渐收至 +1 dB，给强奏瞬态留出余量。
  const strong = Math.min(1, Math.max(0, (velocity - VELOCITY_TIERS.ffMin + 0.2) / 0.2));
  const liftDb = (2.5 - 1.5 * strong) * t * t * (3 - 2 * t);
  return base * 10 ** (liftDb / 20);
}

// 以录音激励阻尼谐振器。低音补第二分音，高音补基频，Q = π f τ。
// 与直达声共用力度滤波、制音器及声部生命周期，踏板不产生额外声部。
export function stringMode(midi, tuningA4, velocity) {
  const fundamental = midiToFreq(midi, tuningA4);
  const frequency = fundamental * (midi < 45 ? 2 : 1);
  const decay = 0.045 + 0.115 / (1 + fundamental / 500);
  return { frequency, q: Math.PI * frequency * decay, gain: 0.11 + velocity * 0.06 };
}

export const VOICING_VELOCITIES = Object.freeze([0.30, 0.4, VELOCITY_TIERS.ppMax, 0.50, 0.62, 0.77, VELOCITY_TIERS.ffMin, 0.84, 0.92]);

// node scripts/audio-probe.mjs --fit=full / --fit=lean 生成下表。
// 每行一个力度，每个键依次存早段、主体、延音，单位 1/8 dB，索引 32 表示 0 dB。
export const VOICING_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const IOWA_V3 = {
  full: [
    "gggfggbgnjiXlhZeeldgkdhmjgajgekghdhfdgeffejghhhhhfefhheghdgfjgeihglhicfWcgZfjcidQhfQgfLfgVegUdiYifGjgMigPegYgfXjfZcgjehnegqigmhirhjpfcvef0cd1jjpkisjhqceygf3kf7efzed1dX0mv/nw+r57lU9lg/ms/pnyoo2ol0ty1xrw4enh23h2xh9z/oe6vj2xl1vg6pUpzZrx9mhJjhWhjigiffjUhflieZidJgj0ggg",
    "gggfggdfmjjXlhbbenfgjehchgiiggkfedhfehddejkedhhigiheffghigfefffiihlfechYcgZjiYheTheQfhLggVfhTdiZgeJkfJihRfgUfdTijiegidhmecnihoihpiloebveg3fctghvllzecddi7gg3lf5eavdg1dZ+oq+kw7s3/jawld/on8r4/kr6zZot52osx/ajh//jsro/vxqb5uq1unwue3pSpyZqy9nhMlhZikehihfjVhfkheaidLgjzggg",
    "gggggggfjijZhhgafmhggifUfhqhhiifefgdfibcenkdbgihgjiefdihjjfbafjjjiiebfgWcgakgWffXhePfhLgfSgiUeiYddPleEhiTggTfbQhmmfghdhlebnjiojgphknddxff3hbmfgwlm2cddek/gg2le0fVxakxbe/xj/g1ypo/lokkY/ro4u//io6/Ylk/1rmr7j1o4+kqr23in8a7nzuxutsfzmLqwWqz9qiSmjgjkXhiggkZhfihfchcQfkxggg",
    "gggggghfhihcehkdfhghgkdUehrghihgghfcgiacfpieehhegihefeihjkebYgmkjhfebjeTehZhhafgXhePgfKhfOgjVejWdcTlfChhSghYgcSgmgggjdgkecpkimjhsegocgxhe2ickefxkkzefidl/fh2latgW7Zlsce7xj/g1nje/rvijW/sx/y//ll5+Zrh/yyclt4/2rwisv8ual/d+hkp6+urltkHqwSp09slVnksklRiiYgkihefgghibYfltggg",
    "gggggghggifddilfgeehikdYfhngghhgihfdghZdgohfhigdggfdgghhikfbZhnkifefckdSfiaehefgVhfQheLhfMgjVejUdcTkgEigRfheheUgkYggldgjedslhkjitdepcixid1icjdgxkivghndl/eg1kXqga/aksde1vl/g1mhe/vqiiY/q2/076no62c0h/u2amm///iqiv09sXm/e9fUp+/xrlskGqwRoz9snVokzklQjiQgjohecgilibdflqggg",
    "ggghggfffifefimgfZegefhijdhggggikghhffZfghifhhhggfYcgohgfjfabirkhcggbieVdibfiehdOfhVhcJghOgiXiiQbdSifGkhSbhggeQkjXffldfieesjgnikufeoeixgczjdnckxjgsinyfbseh6kbwec/bi1cnzyh/c62ik/5Wjeh/kz/250ns52j5fzf6iyjx03p3jxz46es0j1hPx3/rrjskImuYov7voTnksknaihQgjihefhhqhdhfklggg",
    "ggghhhgfeifegilgfZfgdeilkdfgfggimfhifeahhdhfhhhigfWdhrgfeigadipjhchhcheWdibficicNeiWhcJgiRgiXkiQcePhfJkhSchegeQkjZefjegiefrigphkuhfpggvfcxhdsgpwifrkp0gYmgj7mg2hg5hj9gszzn/h89qv44Ungm/ky/12yot6zr7hqc6n1nkrww+lxvz/i4nqwkU2x/orfqoRlrXrt1toZnlpjodhhSgjbhfighqhelgihggg",
    "hhghiiifdigeiijhfbghdfijkfghghhjngifgfbihchghhihigXfhphgehhcgiljifijfgfVfiZgibiePghUgdJhjUgiVljTefKhfMjhSehbhgTjjaffhggiggpihphkuiishetfdvfdxjpvjhqmowfcrii6nj9ij0jj5ik2uv8n47u5uvW/ml/nu/xyypu6tx7qpi4pzxdop38n1rt/k/hvxpd4x3orboqVkoVwuxsokpmojobijWhjViimihpgfohifhhg",
    "iighjjkhcjifjjhhhfhiehicjijiijijniibihdjiehihjigjhbhjkhigihejjgjjgjkkhgUhiXhjajgShhRggKjjWkjTllWggHhhNjhQhjXhjZjkchgfjikiiniipiktjlvherhgvgewlnunlsomqfgyjk6ol/klukj1kf5r09s14u9usZ/qk/qq/sw1rv5pz7yut4qw7esm70n8sq/l8iq4uq4yypqXosUkmSzxzsqoqnqloYkkZikSjkoiinihpijeiig",
  ],
  lean: [
    "gggfggbgnjhYlhZeekdgkdhnjgZjgekghdhfdgeffejgihhhhfdfhheggdggjgeihglhicfWcgYejcidQhfQhfLfgVegUdiYifGjgNigOegYggYjfYcgjehnegqigmiirhjpfcvef0cd2jjpkirkiscdwgf3jf7eg0ed1dWzlv/ow+q56lT+lh/ms/plwpn1nn1tx0yqw3foh01h2xh8z/of6vj1xlzwi1tcnmatt8lkTijbhjigiffjVhflieZidJgj0ggg",
    "gggfgibggiiblhcdejegjegkigcigfjfidhfegdffchhjhhhgfegghfghfghigdhgfjhjdgWdgXeiaieShfQhfJfhWehVdjbjeDjgMjgPdgXgfXieWdhkehodhsjgkihpiinecxefzcczjkskjukkwcbtge2je6eh1ed2dW0lx/nw9q53lT/lh/mr/qnxqp2or2tvzyqx3hqizzjzvi1u8qk3wmzzqywc0tZnmatt6mkWkjehkggiffjVhfkieaidMgjxggg",
    "gggfgjdgbhifkhgdfgfggggghgghghhfkehdfgdgfcfhkghhgfdhgigghgghhgchgfihjegWefXehZieThfQheIehXehWdjdjdBjfLjgPdgXffXifXehkehoditkfkjhpiipedxeexdbvjkvjkwjlycbrge2je7ehzed2dW1lx/nv7q41lU/lg/mp/qqyqs3pv3usxyqx3jsjyykysj1m6rs2wsyzyvtTvsWnmZtt1omcmkiikdhiegjWhfkhfdidUgipggg",
    "gggggiggchhgiggefgfggfgfhghggihgkfhdggdggdfgiggggfcghjgghfghhgchgfhhiegWegXfhaheThfQheJehXehVdjbjdDifMifOegYggZigZeghehndhrkflihriirfdufewebvikvjjvjkwcctge3ie9fgxed2dX2lx/nv6q2zlV/lg/mn/qs1qu4p05vpvzpw4ksjxyjzui6o7no3trzvxprVqqWnmXsuwpoinlmjlaiibgiTggqhgjhedggiggg",
    "ggggghhgfhgfigeefheghehfhfgggihgkfgcfgeggefghhgghfcghjfgheghigdigfihiegWegYfibheSgfQheKehWehUeiYjeFhfMifOfgYggZigbeffegldhqjgmihshjtfctfewecwhktjjujjucdvff4ie+fhxfd2eY4kw9nu6q1zmV/lg/ml/qu3qw5p37wnt0ov5krjx0i0vh9t7kj3soztsnpampYmmXtuupqlolnklZjiYigOfhxghnfgihfeggg",
    "ggghghhfehggighefffgffgdhgiggiiglegcfgdgfdghjgghggdggifghegiigcjgejggcgZegYfiaheSgfQgfLfhUghTfiYheGhfOhgTfgUggXigZefieglefnihphithkufbrfewecyhjsjjtjjrcdxfe4hc7gjzff5fa9ju5mu4p3ymV/lf/lk/sw3qv5p17wpu1ov6irj00k3xk/y3efynkwrnoqemqcilexvpqohqkjjmdijYhhLghzghphglhfcggg",
    "ggghhihfdigghghffffgffgdhgjggjhhlfgcffdgfcghkgghggdggiffgeghigdjhejggdgYegYfiaheSgfQgfMghUghTgiYheGhfOhgUfgTggXihZefifglefmihqhjuhkvfbrfewedyijskjslkqefyhg4je6jnzjj6jd/nx2qy3t7xoX/nh/mm/tw3qu5p08xrt1pv6grk20l6wn/w1dgynkxrlorgmscknfwtorohqkkindijYhiLgixghphfnhgcggg",
    "hhghijifbigfihiggegheghcihjhhjhimghbhgdhgdghjhhghhchhigggggfiieiigjiifgWfhXgiaifTggQggLhiVhiThjXheGhgOigTghUhhXiiaffhgglggmiiqhjuilvgcqgfwfdyjlslksmlpefzii5lh+kmwkj3kd9pz6rz3t9wqY/pi/oo/sv3qu5pz8ytt3pv7frl50m8vo/r3el1qnzuqoqdmrYknXxuvrolqlojnaijYhjOhishhogfpihdhhg",
    "iighjjkhbjifjjhhhfhiehicjikiikijniiaiidiifhihjifjhchjjhighhejjfjjgkkkggUhiXhjajhShhQggKjjWkjTklWhgHhhNjhQhjXhjZikchgfjikiinijpikujmvherhgwgewlmunmtompfhzjj6nl/klukj1ke6r09s14u9vsa/qk/qp/rv1rv4p07zvu4qv8etm7zn9sp/l6hp5ur3yxpqXosVkmSzxzsqoqnqloYkkZikRjkoiinihpijeiig",
  ],
};

export function voicingGains(tier, midi, velocity) {
  const grid = VOICING_VELOCITIES;
  let hi = 1;
  while (hi < grid.length - 1 && velocity > grid[hi]) hi++;
  const weight = Math.max(0, Math.min(1, (velocity - grid[hi - 1]) / (grid[hi] - grid[hi - 1])));
  const rows = IOWA_V3[tier];
  const gain = stage => {
    const index = 3 * (midi - 21) + stage;
    const a = VOICING_ALPHABET.indexOf(rows[hi - 1][index]) - 32;
    const b = VOICING_ALPHABET.indexOf(rows[hi][index]) - 32;
    return 10 ** ((a + weight * (b - a)) / 160);
  };
  return [gain(0), gain(1), gain(2)];
}

function shapeVoice(param, peak, at, gains) {
  const [early, body, sustain] = gains;
  param.setValueAtTime(peak, at + 0.045);
  param.exponentialRampToValueAtTime(peak * early, at + 0.075);
  param.setValueAtTime(peak * early, at + 0.13);
  param.exponentialRampToValueAtTime(peak * body, at + 0.175);
  param.setValueAtTime(peak * body, at + 0.26);
  param.exponentialRampToValueAtTime(peak * sustain, at + 0.35);
  param.setValueAtTime(peak * sustain, at + 0.65);
  param.exponentialRampToValueAtTime(peak, at + 1.4);
}

const SAMPLE_LAYERS = [
  { layer: "pp", calibration: 12.5, velocity: VELOCITY_TIERS.ppMax - 0.09 },
  { layer: "mf", calibration: 2.35, velocity: (VELOCITY_TIERS.ppMax + VELOCITY_TIERS.ffMin) / 2 },
  { layer: "ff", calibration: 3.45, velocity: VELOCITY_TIERS.ffMin + 0.08 },
];

// 只在解码时测量起音与前 300ms 双声道能量，不在触键回调中扫描 PCM。
// 按音域柔和修整离群电平，保留录音的力度层差异和高音自然衰减。
export function measurePianoSample(buffer, midi, layer, gainDb = 0) {
  const rate = buffer.sampleRate;
  const frames = Math.min(buffer.length, Math.round(rate * SAMPLE_WINDOW));
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(buffer.numberOfChannels - 1);
  let energy = 0;
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    energy += left[i] * left[i] + right[i] * right[i];
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  // 去掉各层不同的录音前导空白，留出 3ms 给琴槌起音。
  let onset = 0;
  const limit = Math.min(frames, Math.round(rate * 0.04));
  while (onset < limit && Math.max(Math.abs(left[onset]), Math.abs(right[onset])) < peak * 0.025) onset++;
  const offset = Math.max(0, onset / rate - 0.003);

  const layerDb = layer === "pp" ? -2 : layer === "ff" ? 1.5 : 0;
  const registerDb = -Math.max(0, 48 - midi) * 0.17 - Math.max(0, midi - 78) * 0.45;
  const targetDb = -16 + registerDb + layerDb;
  const calibration = SAMPLE_LAYERS.find(entry => entry.layer === layer).calibration;
  const levelDb = 10 * Math.log10(energy / (2 * frames)) + gainDb + 20 * Math.log10(calibration);
  const trimDb = Math.max(-6, Math.min(6, (targetDb - levelDb) * 0.8));
  return { offset, gain: 10 ** ((gainDb + trimDb) / 20) };
}

// 同一琴键的不同录音并不总是互不相关。按播放时的音高和起点对齐，
// 估计前 200ms 的相关系数，避免交叉淡化时基音互相抵消或过度叠加。
export function layerCorrelation(a, startA, b, startB, rateB) {
  const rate = a.sampleRate;
  const first = Math.round(startA * rate);
  const second = Math.round(startB * rate);
  const frames = Math.min(rate * 0.2, a.length - first, (b.length - second - 1) / rateB);
  let aa = 0, bb = 0, ab = 0;
  for (let ch = 0; ch < Math.min(a.numberOfChannels, b.numberOfChannels); ch++) {
    const x = a.getChannelData(ch);
    const y = b.getChannelData(ch);
    for (let i = 0; i < frames; i += 4) {
      const pos = second + i * rateB;
      const j = Math.floor(pos);
      const u = x[first + i];
      const v = y[j] + (y[j + 1] - y[j]) * (pos - j);
      aa += u * u;
      bb += v * v;
      ab += u * v;
    }
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export function lookupSampleLayer(bank, midi, tuningA4 = 440) {
  let nearest = null;
  let distance = Infinity;
  for (const sample of bank) {
    const diff = Math.abs(midi - sample.midi);
    if (diff < distance) {
      nearest = sample;
      distance = diff;
      if (diff === 0) break;
    }
  }
  if (distance > 3) return null;
  return {
    buffer: nearest.buffer,
    sampleGain: nearest.sampleGain ?? 1,
    playbackRate: Math.pow(2, (midi - nearest.midi) / 12) * (tuningA4 / 440),
  };
}

function crossfade(velocity, midpoint, halfWidth) {
  const position = Math.max(0, Math.min(1, (velocity - midpoint + halfWidth) / (2 * halfWidth)));
  return position * Math.PI / 2;
}

export function resolveSampleMix(banks, midi, velocity, tuningA4 = 440) {
  const ppToMf = crossfade(velocity, VELOCITY_TIERS.ppMax, 0.09);
  const mfToFf = crossfade(velocity, VELOCITY_TIERS.ffMin, 0.08);
  const weights = [Math.cos(ppToMf), Math.sin(ppToMf) * Math.cos(mfToFf), Math.sin(mfToFf)];
  const available = SAMPLE_LAYERS.flatMap((layer, index) => {
    const sample = lookupSampleLayer(banks[layer.layer], midi, tuningA4);
    return sample ? [{ ...layer, ...sample, weight: weights[index] }] : [];
  });
  const isMultiLayer = available.length > 1;
  if (available.length === 0) return { mix: [], isMultiLayer };

  const mix = available.filter(({ weight }) => weight >= 0.02);
  if (mix.length === 0) {
    const closest = available.reduce((best, part) =>
      Math.abs(velocity - part.velocity) < Math.abs(velocity - best.velocity) ? part : best);
    mix.push({ ...closest, weight: 1 });
  }
  const power = Math.hypot(...mix.map(({ weight }) => weight));
  for (const part of mix) {
    part.weight /= power;
    if (!isMultiLayer && part.layer === "mf") part.calibration = 2.45;
  }
  return { mix, isMultiLayer };
}

function mixPowerFactor(mix, settings) {
  if (mix.length !== 2) return 1;
  const [mf, other] = mix[0].layer === "mf" ? mix : [mix[1], mix[0]];
  const correlation = settings.get(other.buffer).correlations.get(mf.buffer) ?? 0;
  // 等功率混音的交叉项。最深的相消也限制在约 +4 dB 补偿内。
  return Math.max(0.4, 1 + 2 * mf.weight * other.weight * correlation);
}

// 录音 trim 只负责粗调。再从实际播放起点量 300ms，按目标键移调，
// 模拟基频一半处的高通与立体声声像。缓冲只用于加载期的能量和交叉项计算。
function attackSignal({ buffer, playbackRate, sampleGain }, midi, offset) {
  const rate = buffer.sampleRate;
  const first = Math.round(offset * rate);
  const frames = Math.round(rate * SAMPLE_WINDOW);
  const signal = new Float32Array(2 * frames);
  const w = 2 * Math.PI * rumbleCutoff(midi) / rate;
  const alpha = Math.sin(w) / (2 * 10 ** (RUMBLE_Q / 20));
  const a1 = -2 * Math.cos(w) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  const b0 = (1 + Math.cos(w)) / (2 * (1 + alpha));
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    let prev = 0, older = 0;
    for (let i = 0; i < frames; i++) {
      const pos = first + i * playbackRate;
      const j = Math.floor(pos);
      if (j + 1 >= data.length) break;
      const input = data[j] + (data[j + 1] - data[j]) * (pos - j);
      const state = input - a1 * prev - a2 * older;
      signal[ch * frames + i] = sampleGain * b0 * (state - 2 * prev + older);
      older = prev;
      prev = state;
    }
  }
  if (buffer.numberOfChannels === 2) {
    const pan = samplePan(midi);
    const angle = Math.abs(pan) * Math.PI / 2;
    const near = pan > 0 ? frames : 0;
    const far = frames - near;
    const cross = Math.sin(angle), direct = Math.cos(angle);
    for (let i = 0; i < frames; i++) {
      signal[near + i] += cross * signal[far + i];
      signal[far + i] *= direct;
    }
  }
  return signal;
}

function meanProduct(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum / a.length;
}

function measureKey(banks, settings, midi) {
  const signals = {};
  const power = {}, cross = {};
  const polarity = { pp: 1, mf: 1, ff: 1 };
  for (const { layer } of SAMPLE_LAYERS) {
    const part = lookupSampleLayer(banks[layer], midi);
    if (!part) continue;
    const signal = attackSignal(part, midi, settings.get(part.buffer).offset);
    signals[layer] = signal;
    power[layer] = meanProduct(signal, signal);
  }
  if (!signals.mf) return null;
  for (const layer of ["pp", "ff"]) {
    if (!signals[layer]) continue;
    cross[layer] = meanProduct(signals.mf, signals[layer]);
    // 相关系数低于 -0.6 时，等权混音的相消会超过 4 dB。整层双声道一起反相，
    // 同一键在独奏与交叉淡化时保持相同极性，不改变共用录音或左右声道关系。
    if (cross[layer] < -0.6 * Math.sqrt(power.mf * power[layer])) polarity[layer] = -1;
  }
  // 同力度的黑白键共用音区曲线。C3 以下减轻低音堆积，E5 以上渐弱，C7 以上加快衰减。
  // 目标为力度包络、最高音区补偿和总线压缩之前的双声道 RMS。
  const targetDb = -16.55 - Math.max(0, 48 - midi) * 0.15
    - Math.max(0, midi - 76) * 0.43 - Math.max(0, midi - 96) * 0.35;
  return { power, cross, polarity, targetDb };
}

// 直接代入本次触键的混音权重，含两层的相位交叉项。只需 1–2 个声源的统计量，
// 不在按键时读取 PCM，也不在加载时穷举力度。与已有的相消补偿合计时只算一次。
export function sampleBalance({ power, cross, targetDb }, mix, velocity, powerFactor) {
  let energy = 0, product = 1;
  for (const { layer, weight, calibration } of mix) {
    const gain = weight * calibration;
    energy += gain * gain * power[layer];
    product *= gain;
  }
  if (mix.length === 2) energy += 2 * product * cross[mix[0].layer === "pp" ? "pp" : "ff"];
  // 保留 pp 到 ff 约 3 dB 的层间动态，极弱和极强端交由原力度包络控制。
  const v = Math.max(SAMPLE_LAYERS[0].velocity, Math.min(SAMPLE_LAYERS[2].velocity, velocity));
  const layerDb = 6 * (v - SAMPLE_LAYERS[1].velocity);
  const measuredDb = 10 * Math.log10(Math.max(0, energy) / powerFactor);
  const delta = Math.max(-4, Math.min(4, targetDb + layerDb - measuredDb));
  return 10 ** (delta / 20);
}

async function measureKeyboard(banks, settings) {
  const levels = new Map();
  // 手机上分片让出主线程，整张表完成后再切换。
  let start = performance.now();
  for (let midi = 21; midi <= 108; midi++) {
    const stats = measureKey(banks, settings, midi);
    if (stats) levels.set(midi, stats);
    if (performance.now() - start >= 6) {
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
  return levels;
}

function damperPosition(depth) {
  return Math.max(0, (depth - PEDAL_ZONES.damp) / (PEDAL_ZONES.free - PEDAL_ZONES.damp));
}

export function damperTimeConstant(depth) {
  if (depth > PEDAL_ZONES.free) return Infinity;
  return 0.25 + (8 - 0.25) * Math.pow(damperPosition(depth), 1.5);
}

export function selectVoiceToSteal(voices, midi, when) {
  function priority(voice) {
    if (voice.midi === midi && voice.startAt <= when) return 0;
    return voice.keyUpAt <= when ? 1 : 2;
  }

  return voices.reduce((best, voice) => {
    const rank = priority(voice);
    const bestRank = priority(best);
    if (rank !== bestRank) return rank < bestRank ? voice : best;
    if (rank === 2 && voice.energy !== best.energy) return voice.energy < best.energy ? voice : best;
    return voice.startAt < best.startAt ? voice : best;
  });
}

function damperLevelAt(envelope, when) {
  const segment = envelope.findLast(({ at }) => at <= when);
  return segment ? segment.level * Math.exp(-(when - segment.at) / segment.tau) : 1;
}

function holdParamAtTime(param, when, level) {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(when);
  } else {
    param.cancelScheduledValues(when);
  }
  param.setValueAtTime(level, when);
}

function isMobileDevice() {
  const device = globalThis.navigator;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(device?.userAgent ?? "") ||
    (device?.platform === "MacIntel" && device.maxTouchPoints > 1);
}

export function sampleTier(device = globalThis.navigator, display = globalThis.screen) {
  return device?.deviceMemory <= 4 ||
    (device?.maxTouchPoints > 0 && Math.min(display.width, display.height) < 900)
    ? "lean" : "full";
}

export function sampleWaves(sampleList, tier) {
  const waves = [[], [], []];
  for (const { name, url, layer = "mf", gainDb = 0 } of sampleList) {
    const midi = noteNameToMidi(name);
    if (midi === null || !url) continue;
    const bank = layer === "pp" || layer === "ff" ? layer : "mf";
    const anchor = (midi - 21) % 3 === 0;
    if (tier === "lean" && bank === "mf" && !anchor) continue;
    const centralAnchor = anchor && midi >= 48 && midi < 84;
    const wave = bank !== "mf" ? 2 : centralAnchor ? 0 : 1;
    waves[wave].push({ midi, layer: bank, url, gainDb });
  }
  // 先向高低两端补齐小三度采样，再加载相邻半音，减少启动时回退到合成音的琴键数。
  const priority = ({ midi }) => (midi - 21) % 3 === 0 ? Math.abs(midi - 66) : 88;
  waves[1].sort((a, b) => priority(a) - priority(b));
  return waves;
}

export function midiToFreq(midi, tuningA4 = 440) {
  return tuningA4 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES_SHARP[midi % 12]}${octave}`;
}

export function noteNameToMidi(name) {
  const m = String(name).trim().match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!m) return null;
  const map = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let semi = map[m[1].toUpperCase()];
  if (m[2] === "#") semi += 1;
  if (m[2] === "b") semi -= 1;
  const octave = parseInt(m[3], 10);
  return (octave + 1) * 12 + semi;
}

const PROFILES = {
  steinway_grand: {
    label: "施坦威三角琴（88键实录）",
    brightness: 1.0,
    detuneCents: 0,
    hammerGain: 0,
    reverbWet: 0.14,
    decayScale: 1.0,
    isSampled: true,
  },
  grand_warm: {
    label: "温润三角琴（合成）",
    brightness: 1.0,
    detuneCents: 2.2,
    hammerGain: 0.16,
    reverbWet: 0.22,
    decayScale: 1.05,
  },
  upright_intimate: {
    label: "柔和立式琴房（合成）",
    brightness: 0.72,
    detuneCents: 3.4,
    hammerGain: 0.12,
    reverbWet: 0.14,
    decayScale: 0.85,
  },
  bright_concert: {
    label: "明亮音乐厅（合成）",
    brightness: 1.38,
    detuneCents: 1.6,
    hammerGain: 0.22,
    reverbWet: 0.30,
    decayScale: 1.15,
  },
  custom_samples: {
    label: "施坦威三角琴（88键实录）",
    brightness: 1.0,
    detuneCents: 0,
    hammerGain: 0,
    reverbWet: 0.14,
    decayScale: 1.0,
    isSampled: true,
  },
};

const SPACE_PRESETS = {
  dry: { label: "琴房干声", wetScale: 0.25 },
  salon: { label: "沙龙共鸣", wetScale: 1.0 },
  hall: { label: "音乐厅", wetScale: 1.85 },
};

export class PianoAudioEngine extends EventTarget {
  constructor({ context = null } = {}) {
    super();
    this.ctx = context;
    this.masterGain = null;
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.noiseBuffer = null;

    this.profile = "steinway_grand";
    this.volume = 0.82;
    this.muted = false;
    this.pedalDepth = 0;
    this.pedalChanges = [];
    this.tuningA4 = 440; // 支持 440Hz / 442Hz 古典基准音高
    this.space = "salon"; // dry | salon | hall

    this.activeVoices = new Set();
    this.readyVoices = null;
    this.readyFallbacks = [];
    this.prepareTimer = null;
    this.voiceLimit = isMobileDevice() ? 48 : 96;

    // 本地热插拔真实钢琴三层力度采样池（pp 极弱 / mf 88键全覆盖 / ff 极强）
    this.sampleLayers = {
      pp: new Map(),
      mf: new Map(),
      ff: new Map(),
    };
    this.sampleSettings = new WeakMap();
    this.keyLevels = new Map();
    this.voicing = null;
    this.sampleLayerBanks = {
      pp: [],
      mf: [],
      ff: [],
    };
    this.sampleBank = [];
    this.sampleMap = this.sampleLayers.mf;
    this.tier = sampleTier();
    this.sampleTotal = 0;
    this.samplesLoaded = false;
    this._loadingPromise = null;
    this.lastDynamicLayer = "mf";
    this.backgrounded = false;
    this.suspendTimer = null;
    this.clockTimer = null;
    this.clockRecovering = false;
    this.clockRetryAfter = 0;
    this.clockDelta = null;
    this.clockRecoveries = 0;
    this.clockError = null;
    this.lastInvalidParam = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      this.ctx = new AudioCtx();
      // The sample manifest can finish loading after the page has been hidden.
      if (this.backgrounded) this.suspendForBackground();
    }
    if (!this.masterGain) {
      if (!("startRendering" in this.ctx)) {
        this.ctx.onstatechange = () => {
          this._emitStatus();
          if (!this.backgrounded && !this.clockRecovering &&
              (this.ctx.state === "interrupted" || this.ctx.state === "suspended")) {
            this.ensureRunning();
          }
        };
      }
      // 主输出带轻微柔化压缩，防止和弦削波失真
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 12;
      compressor.ratio.value = 2.5;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.14;

      const limiter = this.ctx.createDynamicsCompressor();
      // 给满音量、长踏板下连续强奏的瞬态留出余量（44.1 / 48 kHz）。
      limiter.threshold.value = -5.25;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.0005;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();
      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this._createStudioImpulse(1.65, 2.8);

      this.dryGain.connect(compressor);
      this.wetGain.connect(this.convolver);
      this.convolver.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(limiter);
      limiter.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(0.06);
      this._applyProfileGains();
    }
    return this.ctx;
  }

  _createStudioImpulse(durationSec, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buf = this.ctx.createBuffer(2, len, rate);
    // 直达声先到，反射声稍后渐入，让密集和弦的琴槌轮廓保持清晰。
    const predelay = Math.round(rate * 0.014);
    // 同一房间的反射应当稳定。固定噪声种子，左右声道使用连续的独立片段。
    let seed = 0x4a465350;
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = predelay; i < len; i++) {
        const t = (i - predelay) / (len - predelay);
        const buildup = Math.min(1, (i - predelay) / (rate * 0.018));
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const white = seed / 0x80000000;
        // 低通平滑，模拟木质琴房温暖反射而非金属噪点
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * buildup * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  _createNoiseBuffer(durationSec) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buf = this.ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (rate * 0.012));
    }
    return buf;
  }

  _applyProfileGains() {
    if (!this.dryGain || !this.wetGain) return;
    const cfg = PROFILES[this.profile] || PROFILES.grand_warm;
    const spaceCfg = SPACE_PRESETS[this.space] || SPACE_PRESETS.salon;
    const wet = Math.min(0.42, cfg.reverbWet * spaceCfg.wetScale);
    this.dryGain.gain.value = 1 - wet * 0.35;
    this.wetGain.gain.value = wet;
  }

  setProfile(profile) {
    if (PROFILES[profile]) {
      this.profile = profile;
      this._applyProfileGains();
      this._queueVoicePrep();
    }
  }

  setTuning(hz) {
    const val = Number(hz);
    if (val >= 415 && val <= 466) {
      this.tuningA4 = val;
    }
  }

  setSpace(space) {
    if (SPACE_PRESETS[space]) {
      this.space = space;
      this._applyProfileGains();
    }
  }

  setVolume(val) {
    const volume = Number(val);
    if (!Number.isFinite(volume)) {
      this.lastInvalidParam = "volume";
      return;
    }
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  needsResume() {
    return !this.ctx || this.ctx.state !== "running";
  }

  cancelClockWatch() {
    clearTimeout(this.clockTimer);
    this.clockTimer = null;
  }

  cancelPendingSuspend() {
    clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
  }

  suspendForBackground() {
    this.backgrounded = true;
    clearTimeout(this.prepareTimer);
    this.prepareTimer = null;
    this.cancelClockWatch();
    this.cancelPendingSuspend();
    if (!this.ctx || this.ctx.state === "closed" || "startRendering" in this.ctx) return;

    const suspendNow = () => {
      if (!this.backgrounded || !this.ctx || this.ctx.state !== "running") return;
      this.ctx.suspend().catch(() => {});
    };
    if (this.activeVoices.size > 0) {
      this.allNotesOff({ fadeSec: 0.015 });
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null;
        suspendNow();
      }, 25);
    } else {
      suspendNow();
    }
  }

  resumeFromBackground() {
    this.backgrounded = false;
    this.cancelPendingSuspend();
    if (this.ctx && this.ctx.state !== "closed") this.ensureRunning();
    this._queueVoicePrep();
  }

  ensureRunning() {
    if (this.backgrounded) return this.ctx;
    const ctx = this.ensureContext();
    if (ctx.state === "running") {
      this.watchClock();
    } else if (ctx.state !== "closed" && !("startRendering" in ctx)) {
      // 保留用户手势中的同步 resume 调用机会。
      ctx.resume().catch(error => { this.clockError = error.name; });
    }
    return ctx;
  }

  watchClock() {
    const ctx = this.ctx;
    if (this.backgrounded || !ctx || ctx.state !== "running" || "startRendering" in ctx ||
        this.clockTimer !== null || this.clockRecovering ||
        performance.now() < this.clockRetryAfter) return;

    const start = ctx.currentTime;
    this.clockTimer = setTimeout(() => {
      this.clockTimer = null;
      if (this.backgrounded || ctx !== this.ctx || ctx.state !== "running") return;
      this.clockDelta = ctx.currentTime - start;
      if (this.clockDelta === 0) void this.recoverClock(ctx);
    }, 500);
  }

  async recoverClock(ctx) {
    if (this.backgrounded || this.clockRecovering) return;
    this.clockRecovering = true;
    this.clockRecoveries++;
    try {
      await ctx.suspend();
      if (!this.backgrounded && ctx === this.ctx && ctx.state !== "closed") await ctx.resume();
      this.clockError = null;
    } catch (error) {
      this.clockError = error.name;
    } finally {
      this.clockRecovering = false;
      this.clockRetryAfter = performance.now() + 2000;
    }
  }

  unlock() {
    return this.ensureRunning();
  }

  enterPerformance() {
    if (this.backgrounded) return;
    const ctx = this.ensureRunning();
    const silent = ctx.createBufferSource();
    silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    silent.connect(ctx.destination);
    silent.start();
    if (!("startRendering" in ctx)) this.readyVoices ??= [];
    this._queueVoicePrep();
  }

  _emitStatus() {
    const { pp, mf, ff, total: ready } = this.getLoadedLayerSummary();
    this.dispatchEvent(new CustomEvent("audio:status", { detail: {
      state: this.ctx.state,
      loaded: { pp, mf, ff },
      total: this.sampleTotal,
      readyRatio: this.sampleTotal ? ready / this.sampleTotal : 0,
      tier: this.tier,
    } }));
  }

  _registerDecodedSample(midi, buffer, layer = "mf") {
    const l = this.sampleLayers[layer] ? layer : "mf";
    // 补载录音会改变附近琴键的最近邻，旧能量不能套用到新混音上。
    this.keyLevels.clear();
    this.sampleLayers[l].set(midi, buffer);
    this.sampleLayerBanks[l] = Array.from(this.sampleLayers[l].entries())
      .map(([m, buf]) => ({ midi: m, buffer: buf, sampleGain: this.sampleSettings.get(buf).gain }))
      .sort((a, b) => a.midi - b.midi);
    if (l === "mf") {
      this.sampleBank = this.sampleLayerBanks.mf;
    }
    this.samplesLoaded =
      this.sampleLayerBanks.mf.length > 0 ||
      this.sampleLayerBanks.pp.length > 0 ||
      this.sampleLayerBanks.ff.length > 0;
  }

  getLoadedLayerSummary() {
    const pp = this.sampleLayers.pp.size;
    const mf = this.sampleLayers.mf.size;
    const ff = this.sampleLayers.ff.size;
    const activeLayers = (pp > 0 ? 1 : 0) + (mf > 0 ? 1 : 0) + (ff > 0 ? 1 : 0);
    return { pp, mf, ff, total: pp + mf + ff, activeLayers };
  }

  /**
   * 并发渐进加载施坦威三层力度采样（先核心 mf 中音区秒响，再补齐 pp / ff 真实力度层）
   */
  async loadLocalSamples(sampleList, onProgress = null) {
    if (!Array.isArray(sampleList) || sampleList.length === 0) {
      return this.getLoadedLayerSummary().total;
    }
    if (this._loadingPromise) {
      return this._loadingPromise;
    }

    this.voicing = null;
    const waves = sampleWaves(sampleList, this.tier).map((wave) =>
      wave.filter(({ midi, layer }) => !this.sampleLayers[layer].has(midi)));
    const ctx = this.ensureContext();
    this.sampleTotal = this.getLoadedLayerSummary().total + waves.reduce((n, wave) => n + wave.length, 0);

    const decode = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
      return ctx.decodeAudioData(await res.arrayBuffer());
    };

    const loadOne = async ({ midi, layer, url, gainDb }) => {
      let buffer;
      const beforeUnlock = ctx.state !== "running" && !("startRendering" in ctx);
      try {
        buffer = await decode(url);
      } catch (error) {
        if (!beforeUnlock) throw error;
        // iOS 解锁前若无法解码，只保留任务信息；重试时重新取文件。
        if (ctx.state !== "running") {
          await new Promise((resolve) => {
            const onChange = () => {
              if (ctx.state === "running") {
                ctx.removeEventListener("statechange", onChange);
                resolve();
              }
            };
            ctx.addEventListener("statechange", onChange);
          });
        }
        buffer = await decode(url);
      }
      const settings = measurePianoSample(buffer, midi, layer, gainDb);
      if (layer !== "mf") {
        // mf 先于 pp/ff 加载。只分析可在同一键上混合的邻近录音。
        settings.correlations = new WeakMap();
        for (const base of this.sampleLayerBanks.mf) {
          if (Math.abs(base.midi - midi) > 4) continue;
          const baseOffset = this.sampleSettings.get(base.buffer).offset;
          const rate = 2 ** ((base.midi - midi) / 12);
          settings.correlations.set(base.buffer, layerCorrelation(base.buffer, baseOffset, buffer, settings.offset, rate));
        }
      }
      this.sampleSettings.set(buffer, settings);
      this._registerDecodedSample(midi, buffer, layer);
      this._emitStatus();
    };

    this._loadingPromise = (async () => {
      for (const wave of waves) {
        const jobs = wave.values();
        const worker = async () => {
          for (const job of jobs) {
            try {
              await loadOne(job);
            } catch (error) {
              console.warn(`采样加载失败：${job.url}`, error);
            }
            onProgress?.(this.getLoadedLayerSummary(), this.sampleTotal);
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, wave.length) }, worker));
      }
      this.keyLevels = await measureKeyboard(this.sampleLayerBanks, this.sampleSettings);
      // 仅完整解码的对应音库使用预计算包络，加载期间与第三方采样沿用实测增益。
      const { pp, mf, ff } = this.getLoadedLayerSummary();
      if (pp === 28 && mf === (this.tier === "full" ? 88 : 30) && ff === 30 &&
          sampleList.every(row => row.url.includes("samples/v3-iowa-clean/"))) {
        this.voicing = this.tier;
      }
      return this.getLoadedLayerSummary().total;
    })();
    try {
      this._emitStatus();
      return await this._loadingPromise;
    } finally {
      this._loadingPromise = null;
    }
  }

  noteOn(midi, velocity = 0.78, when, source = null) {
    if (this.backgrounded) return;
    if (!Number.isInteger(midi) || midi < 21 || midi > 108 ||
        !Number.isFinite(velocity) || (when != null && !Number.isFinite(when))) {
      this.lastInvalidParam = "noteOn";
      return;
    }
    const ctx = this.ensureRunning();
    const startAt = Math.max(ctx.currentTime, when ?? ctx.currentTime);
    const vel = Math.max(0.08, Math.min(1.0, velocity));

    this.lastDynamicLayer = vel < VELOCITY_TIERS.ppMax ? "pp" : vel > VELOCITY_TIERS.ffMin ? "ff" : "mf";
    const activeProfile = PROFILES[this.profile] || PROFILES.grand_warm;
    if (activeProfile.isSampled && this.samplesLoaded) {
      const { mix, isMultiLayer } = resolveSampleMix(this.sampleLayerBanks, midi, vel, this.tuningA4);
      if (mix.length > 0) {
        this._triggerSampleVoice(midi, vel, startAt, mix, isMultiLayer, source);
        return;
      }
    }

    const cfg = activeProfile.isSampled ? PROFILES.grand_warm : activeProfile;
    this._triggerSynthVoice(midi, vel, startAt, cfg, source);
  }

  _createSynthGraph(withThird, withHammer) {
    const ctx = this.ctx;
    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.7;
    const routing = this._connectVoice(filter, voiceGain);
    const partial = (type) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      const gain = ctx.createGain();
      osc.connect(gain).connect(filter);
      return { osc, gain: gain.gain };
    };
    const main = partial("triangle");
    const detuned = partial("sine");
    const second = partial("sine");
    const third = withThird ? partial("sine") : null;
    main.gain.value = 0.68;
    detuned.gain.value = 0.42;
    let hammer = null;
    if (withHammer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 1.4;
      const ng = ctx.createGain();
      noise.connect(bp).connect(ng).connect(routing.damperTone);
      hammer = { noise, bp, ng };
    }
    return { voiceGain, filter, routing, main, detuned, second, third, hammer };
  }

  _triggerSynthVoice(midi, vel, now, cfg, source) {
    const freq = midiToFreq(midi, this.tuningA4);
    // 音高越高衰减越快，模拟物理琴弦特性
    const pitchNorm = (midi - 21) / 87;
    const decayTime = (4.1 - pitchNorm * 3.1) * cfg.decayScale;

    const reserve = source === null && this.profile === "steinway_grand" ? this.readyFallbacks : null;
    const withThird = freq * 3 < 9500;
    const graph = reserve?.shift() ?? this._createSynthGraph(withThird, this.noiseBuffer && cfg.hammerGain > 0);
    if (reserve) this._queueVoicePrep();
    const { voiceGain, filter, routing, main, detuned, second, third, hammer } = graph;
    if (routing.output.pan) routing.output.pan.value = (pitchNorm - 0.5) * 0.55;
    const peakGain = (0.28 - pitchNorm * 0.06) * Math.pow(vel, 1.35);

    // 柔和低通滤波器：起音瞬间明亮，随后迅速收敛高频
    const maxCutoff = Math.min(11000, freq * (3.2 + vel * 6.0) * cfg.brightness);
    const sustainCutoff = Math.min(4800, freq * (1.7 + vel * 1.6) * cfg.brightness);
    filter.frequency.setValueAtTime(maxCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, sustainCutoff), now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(Math.max(160, freq * 1.35), now + decayTime);

    // 包络：极快柔和起音 + 自然对数衰减
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + 0.006);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0004, peakGain * 0.42), now + 0.22);
    voiceGain.gain.exponentialRampToValueAtTime(0.0003, now + decayTime);

    const nodes = [];
    // 1. 主弦基频（三角波更温润）
    const osc1 = main.osc;
    osc1.frequency.setValueAtTime(freq, now);
    osc1.detune.setValueAtTime(-cfg.detuneCents * 0.5, now);
    osc1.start(now);
    nodes.push(osc1);

    // 2. 双弦微失谐（模拟同音琴弦自然丰满拍音）
    const osc2 = detuned.osc;
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.setValueAtTime(cfg.detuneCents, now);
    osc2.start(now);
    nodes.push(osc2);

    // 3. 二倍频泛音（中低音琴体厚度与清晰度）
    const osc3 = second.osc;
    osc3.frequency.setValueAtTime(freq * 2, now);
    osc3.detune.setValueAtTime(1.1, now);
    second.gain.value = 0.24 * (1 - pitchNorm * 0.45);
    osc3.start(now);
    nodes.push(osc3);

    // 4. 三倍频轻微金属光泽（仅在中等力度以上显现）
    if (withThird) {
      const osc4 = third.osc;
      osc4.frequency.setValueAtTime(freq * 3, now);
      third.gain.setValueAtTime(0.09 * vel, now);
      third.gain.exponentialRampToValueAtTime(0.0005, now + 0.35);
      osc4.start(now);
      nodes.push(osc4);
    }

    // 5. 琴槌击弦瞬态噪声
    if (hammer) {
      const { noise, bp, ng } = hammer;
      bp.frequency.value = Math.min(4200, Math.max(450, freq * 2.4));
      ng.gain.value = cfg.hammerGain * Math.pow(vel, 1.5);
      noise.start(now);
      nodes.push(noise);
    }

    const stopAt = now + decayTime + 0.15;
    for (const node of nodes) node.stop(stopAt);
    this._trackVoice(midi, now, stopAt, peakGain, decayTime, nodes, routing, source);
  }

  _connectVoice(tone, voiceGain) {
    const ctx = this.ctx;
    const damperTone = ctx.createBiquadFilter();
    damperTone.type = "lowpass";
    damperTone.Q.value = -3;
    damperTone.frequency.value = OPEN_DAMPER_CUTOFF;
    const damperGain = ctx.createGain();
    tone.connect(damperTone).connect(voiceGain).connect(damperGain);

    let output = damperGain;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      damperGain.connect(panner);
      output = panner;
    }
    output.connect(this.dryGain);
    output.connect(this.wetGain);
    return { damperTone, damperGain, output };
  }

  // Prepare only unused, single-shot graphs. A played filter retains signal
  // history and a BufferSource cannot be restarted, so neither is recycled.
  _queueVoicePrep() {
    if (!this.readyVoices || this.prepareTimer !== null ||
        (this.readyVoices.length >= READY_VOICES && this.readyFallbacks.length >= READY_FALLBACKS) ||
        this.backgrounded || this.profile !== "steinway_grand") return;
    this.prepareTimer = setTimeout(() => {
      this.prepareTimer = null;
      if (this.profile !== "steinway_grand" || this.ctx.state === "closed") return;
      // Yield between short batches so replenishment cannot occupy a whole frame.
      const deadline = performance.now() + 1;
      do {
        if (this.readyFallbacks.length < READY_FALLBACKS) {
          this.readyFallbacks.push(this._createSynthGraph(true, !!this.noiseBuffer));
        } else if (this.readyVoices.length < READY_VOICES) {
          this.readyVoices.push(this._createSampleGraph(2));
        } else break;
      } while (performance.now() < deadline);
      this._queueVoicePrep();
    }, 0);
  }

  _createSampleGraph(layerCount) {
    const ctx = this.ctx;
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = "lowpass";
    toneFilter.Q.value = 0.5;
    const voiceGain = ctx.createGain();
    const routing = this._connectVoice(toneFilter, voiceGain);
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = "highpass";
    rumbleFilter.Q.value = RUMBLE_Q;
    const string = this.profile === "steinway_grand" ? ctx.createBiquadFilter() : null;
    if (string) {
      string.type = "peaking";
      rumbleFilter.connect(string).connect(toneFilter);
    } else {
      rumbleFilter.connect(toneFilter);
    }
    const layers = [];
    for (let i = 0; i < layerCount; i++) {
      const src = ctx.createBufferSource();
      const layerGain = ctx.createGain();
      src.connect(layerGain).connect(rumbleFilter);
      layers.push({ src, rate: src.playbackRate, gain: layerGain.gain });
    }
    // Resolve the AudioParam handles while preparing the graph. Values still
    // depend on the actual key, tuning, velocity and decoded layers at noteOn.
    return {
      routing, layers, pan: routing.output.pan,
      tone: toneFilter.frequency, envelope: voiceGain.gain, rumble: rumbleFilter.frequency,
      resonance: string && { frequency: string.frequency, gain: string.gain, q: string.Q },
    };
  }

  _triggerSampleVoice(midi, vel, now, mix, isMultiLayer, source) {
    // Scheduled playback and offline renders never consume the live reserve.
    const reserve = source === null && this.profile === "steinway_grand" ? this.readyVoices : null;
    // Consume in connection order to preserve the summation order of simultaneous hits.
    const graph = reserve?.shift() ?? this._createSampleGraph(mix.length);
    if (reserve) this._queueVoicePrep();
    const { routing, layers, pan, tone, envelope, rumble, resonance } = graph;
    if (pan) pan.value = samplePan(midi);

    // 单层采样用较低的滤波截止频率模拟力度变化
    const cutoff = isMultiLayer
      ? 3600 + Math.pow(vel, 1.05) * 14500
      : 1400 + Math.pow(vel, 1.3) * 14500;
    tone.setValueAtTime(Math.min(18500, cutoff), now);
    const dynEnv = Math.pow(vel, isMultiLayer ? 1.12 : 1.32);
    const levels = this.keyLevels.get(midi);
    // 此次触键独有的混音权重，能量估算与实际播放必须使用同一极性。
    if (levels) {
      for (const part of mix) part.weight *= levels.polarity[part.layer];
    }
    const powerFactor = mixPowerFactor(mix, this.sampleSettings);
    const balance = levels ? sampleBalance(levels, mix, vel, powerFactor) : 1;
    const peakGain = sampleRegisterGain(midi, vel) * dynEnv * balance / Math.sqrt(powerFactor);
    envelope.setValueAtTime(0.0005, now);
    envelope.linearRampToValueAtTime(peakGain, now + 0.004 - vel * 0.002);
    if (this.voicing && this.profile === "steinway_grand") {
      shapeVoice(envelope, peakGain, now, voicingGains(this.voicing, midi, vel));
    }

    const nodes = [];
    let duration = 0;
    // 滤除基频以下的采样底噪，避免低通制音后底噪主导尾音。
    rumble.value = rumbleCutoff(midi, this.tuningA4);
    if (resonance) {
      const mode = stringMode(midi, this.tuningA4, vel);
      // peaking 的传递函数等价于直达声 + gain × bandpass(Q)。
      // 补偿峰值滤波器的带宽系数，省去并联混音及额外的 GainNode。
      resonance.frequency.value = mode.frequency;
      resonance.gain.value = 20 * Math.log10(1 + mode.gain);
      resonance.q.value = mode.q / Math.sqrt(1 + mode.gain);
    }
    // A spare input stays silent (no buffer or start) until the whole graph
    // is disconnected. Only started sources count towards voice completion.
    for (let i = 0; i < mix.length; i++) {
      const part = mix[i];
      const { src, rate, gain } = layers[i];
      src.buffer = part.buffer;
      rate.value = part.playbackRate;
      gain.value = part.weight * part.calibration * part.sampleGain;
      const { offset } = this.sampleSettings.get(part.buffer);
      src.start(now, offset);
      nodes.push(src);
      duration = Math.max(duration, (part.buffer.duration - offset) / part.playbackRate);
    }
    this._trackVoice(midi, now, now + duration, peakGain, Math.min(duration, 3), nodes, routing, source);
  }

  _trackVoice(midi, startAt, endAt, peakGain, decayTime, nodes, output, source = null) {
    const voice = {
      midi, source, startAt, endAt, peakGain, decayTime, nodes, ...output,
      closedCutoff: midiToFreq(midi, this.tuningA4) * 0.15,
      keyUpAt: Infinity,
      retireAt: Infinity,
      damping: [],
    };
    let remaining = nodes.length;
    for (const node of nodes) {
      node.onended = () => {
        if (--remaining === 0) {
          voice.output.disconnect();
          this.activeVoices.delete(voice);
        }
      };
    }

    let retrigger;
    let nextVoice;
    const active = [];
    for (const previous of this.activeVoices) {
      if (Math.min(previous.endAt, previous.retireAt) <= startAt) continue;
      active.push(previous);
      if (previous.midi === midi && (previous.source ?? null) === source) {
        if (previous.startAt <= startAt) retrigger = previous;
        else if (!nextVoice || previous.startAt < nextVoice.startAt) nextVoice = previous;
      }
    }
    if (retrigger) {
      this._fadeVoice(retrigger, startAt, VOICE_STEAL_FADE);
    } else if (active.length >= this.voiceLimit) {
      const candidates = active.map((candidate) => {
        const age = startAt - candidate.startAt;
        const amplitude = age < 0 ? 0 :
          candidate.peakGain * Math.exp(-age / candidate.decayTime) * damperLevelAt(candidate.damping, startAt);
        return { ...candidate, energy: amplitude ** 2, voice: candidate };
      });
      // Looking ahead must not irreversibly steal a live voice that may
      // still be held when playback is cancelled.
      const eligible = source === null ? candidates : candidates.filter(c => c.voice.source === source);
      if (eligible.length) {
        const victim = selectVoiceToSteal(eligible, midi, startAt);
        this._fadeVoice(victim.voice, startAt, VOICE_STEAL_FADE);
      } else {
        this._fadeVoice(voice, startAt, VOICE_STEAL_FADE);
      }
    }
    if (nextVoice && nextVoice.startAt < nextVoice.retireAt) {
      this._fadeVoice(voice, nextVoice.startAt, VOICE_STEAL_FADE);
    }
    this.activeVoices.add(voice);
  }

  noteOff(midi, when, source = null) {
    if (when != null && !Number.isFinite(when)) {
      this.lastInvalidParam = "noteOff.when";
      return;
    }
    if (!this.ctx) return;
    const at = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    let voice;
    for (const candidate of this.activeVoices) {
      if (candidate.midi === midi && (candidate.source ?? null) === source && candidate.startAt <= at &&
          at < Math.min(candidate.keyUpAt, candidate.retireAt, candidate.endAt) &&
          (!voice || candidate.startAt >= voice.startAt)) {
        voice = candidate;
      }
    }
    if (!voice) return;
    voice.keyUpAt = at;
    // MIDI 89 以上的琴弦无制音器，松键后仍自然衰减
    if (midi < 89) this._scheduleDamper(voice, at);
  }

  cancelPlaybackSource(source) {
    if (!this.ctx || !source) return;
    const now = this.ctx.currentTime;
    for (const voice of this.activeVoices) {
      if (voice.source === source) this._fadeVoice(voice, now, MIN_FADE);
    }
  }

  finishPlaybackSource(source) {
    if (!this.ctx || !source) return;
    const now = this.ctx.currentTime;
    // Release notes without a matching note-off, but let notes in release decay.
    for (const voice of this.activeVoices) {
      if (voice.source !== source || voice.keyUpAt !== Infinity ||
          voice.startAt > now || now >= Math.min(voice.retireAt, voice.endAt)) continue;
      voice.keyUpAt = now;
      if (voice.midi < 89) this._scheduleDamper(voice, now);
    }
  }

  replacePlaybackPedalPlan(depth, changes) {
    if (!Number.isFinite(depth) ||
        changes.some(change => !Number.isFinite(change.at) || !Number.isFinite(change.depth))) {
      this.lastInvalidParam = "playbackPedal";
      return;
    }
    const now = this.ctx?.currentTime ?? 0;
    if (this._pedalDepthAt(now) === depth && this.pedalChanges.filter(c => c.at > now).length === changes.length &&
        this.pedalChanges.filter(c => c.at > now).every((c, i) => c.at === changes[i].at && c.depth === changes[i].depth)) return;
    this.pedalDepth = depth;
    this.pedalChanges = changes.map(change => ({ ...change }));
    for (const voice of this.activeVoices) {
      const from = Math.max(now, voice.keyUpAt);
      if (voice.midi < 89 && from < Math.min(voice.retireAt, voice.endAt)) this._scheduleDamper(voice, from);
    }
  }

  _pedalDepthAt(when) {
    return this.pedalChanges.findLast(({ at }) => at <= when)?.depth ?? this.pedalDepth;
  }

  get sustainDown() {
    return this._pedalDepthAt(this.ctx?.currentTime ?? 0) >= PEDAL_ZONES.damp;
  }

  setSustain(isDown) {
    this.setPedalDepth(isDown ? 1 : 0);
  }

  setPedalDepth(depth, when) {
    if (!Number.isFinite(depth) || (when != null && !Number.isFinite(when))) {
      this.lastInvalidParam = "pedal";
      return;
    }
    const now = this.ctx?.currentTime ?? 0;
    const at = Math.max(now, when ?? now);
    const value = Math.max(0, Math.min(1, depth));
    if (at === now && this._pedalDepthAt(now) === value) return;

    this.pedalDepth = this._pedalDepthAt(now);
    this.pedalChanges = this.pedalChanges.filter((change) => change.at > now && change.at !== at);
    if (at === now) this.pedalDepth = value;
    else {
      this.pedalChanges.push({ at, depth: value });
      this.pedalChanges.sort((a, b) => a.at - b.at);
    }

    for (const voice of this.activeVoices) {
      const from = Math.max(at, voice.keyUpAt);
      if (voice.midi < 89 && from < Math.min(voice.retireAt, voice.endAt)) {
        this._scheduleDamper(voice, from);
      }
    }
  }

  _scheduleDamper(voice, when) {
    const gain = voice.damperGain.gain;
    const cutoff = voice.damperTone.frequency;
    // 保存衰减曲线以便在任意排程时间取当前电平，Firefox 也能连续抓音。
    const envelope = voice.damping;
    const lastPast = envelope.findLastIndex(({ at }) => at <= this.ctx.currentTime && at < when);
    if (lastPast > 0) envelope.splice(0, lastPast);
    while (envelope.at(-1)?.at >= when) envelope.pop();
    holdParamAtTime(gain, when, damperLevelAt(envelope, when));
    cutoff.cancelScheduledValues(when);

    const changes = [{ at: when, depth: this._pedalDepthAt(when) }];
    for (const change of this.pedalChanges) {
      if (change.at > when && change.at < Math.min(voice.retireAt, voice.endAt)) changes.push(change);
    }
    for (const { at, depth } of changes) {
      const tau = damperTimeConstant(depth);
      const level = damperLevelAt(envelope, at);
      envelope.push({ at, tau, level });
      if (at !== when) gain.setValueAtTime(level, at);
      if (tau !== Infinity) gain.setTargetAtTime(0, at, tau);
      // 制音器接近琴弦时先削弱高次泛音，完全贴合时也会压低基频。
      const openness = tau === Infinity ? 1 : damperPosition(depth) ** 2;
      const hz = voice.closedCutoff * (OPEN_DAMPER_CUTOFF / voice.closedCutoff) ** openness;
      cutoff.setTargetAtTime(hz, at, 0.025);
    }

    if (voice.retireAt < Infinity) this._rampOut(voice);
  }

  _rampOut(voice) {
    const gain = voice.damperGain.gain;
    const when = voice.retireAt;
    holdParamAtTime(gain, when, damperLevelAt(voice.damping, when));
    gain.linearRampToValueAtTime(0, when + voice.fadeSec);
  }

  _fadeVoice(voice, when, fadeSec) {
    if (when >= Math.min(voice.retireAt, voice.endAt)) return;
    voice.retireAt = when;
    voice.fadeSec = fadeSec;
    while (voice.damping.at(-1)?.at >= when) voice.damping.pop();
    this._rampOut(voice);
    let stopAt = Math.min(voice.endAt, when + fadeSec);
    if (voice.startAt > when) stopAt = Math.min(stopAt, voice.startAt);
    voice.endAt = stopAt;
    for (const node of voice.nodes) node.stop(stopAt);
  }

  allNotesOff({ fadeSec = 0.06 } = {}) {
    this.pedalDepth = 0;
    this.pedalChanges = [];
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const fade = Math.max(MIN_FADE, fadeSec);
    for (const voice of this.activeVoices) {
      this._fadeVoice(voice, now, fade);
    }
  }
}

export { PianoAudioEngine as AudioEngine };
