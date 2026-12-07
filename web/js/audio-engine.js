/**
 * 增强型 Web Audio 钢琴音频引擎
 * - 多谐波微失谐弦振 + 琴槌击弦瞬态噪声 + 琴体共振与小厅卷积混响
 * - 完整支持延音踏板（CC64）
 * - 预留本地真实采样包（web/assets/samples/）自动探测与热插拔
 */

const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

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

export class PianoAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.noiseBuffer = null;

    this.profile = "steinway_grand";
    this.volume = 0.82;
    this.muted = false;
    this.sustainDown = false;
    this.tuningA4 = 440; // 支持 440Hz / 442Hz 古典基准音高
    this.space = "salon"; // dry | salon | hall

    this.activeVoices = new Map(); // midi -> Array<voice>
    this.sustainedNotes = new Set();

    // 本地热插拔真实钢琴采样缓冲池（支持 88 键逐键实录 + 渐进并发加载 + iOS 延迟解码兜底）
    this.sampleBank = [];
    this.sampleMap = new Map(); // midi -> AudioBuffer
    this._pendingRawBuffers = new Map(); // midi -> ArrayBuffer（iOS 解锁前兜底）
    this.samplesLoaded = false;
    this._loadingPromise = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();

      // 主输出带轻微柔化压缩，防止和弦削波失真
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;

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
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(0.06);
      this._applyProfileGains();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _createStudioImpulse(durationSec, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const white = Math.random() * 2 - 1;
        // 低通平滑，模拟木质琴房温暖反射而非金属噪点
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * Math.pow(1 - t, decay);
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
    this.volume = Math.max(0, Math.min(1, Number(val)));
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

  unlock() {
    const ctx = this.ensureContext();
    if (this._pendingRawBuffers.size > 0) {
      this._flushPendingDecodes();
    }
    return ctx;
  }

  async _flushPendingDecodes() {
    if (!this.ctx || this._pendingRawBuffers.size === 0) return;
    const entries = Array.from(this._pendingRawBuffers.entries());
    this._pendingRawBuffers.clear();
    for (const [midi, raw] of entries) {
      try {
        const buffer = await this.ctx.decodeAudioData(raw.slice(0));
        this._registerDecodedSample(midi, buffer);
      } catch {
        // ignore single decode failure
      }
    }
  }

  _registerDecodedSample(midi, buffer) {
    this.sampleMap.set(midi, buffer);
    this.sampleBank = Array.from(this.sampleMap.entries())
      .map(([m, buf]) => ({ midi: m, buffer: buf }))
      .sort((a, b) => a.midi - b.midi);
    this.samplesLoaded = this.sampleBank.length > 0;
  }

  /**
   * 并发渐进加载本地真实施坦威钢琴采样（按距离中央 C4 由近到远优先加载，不阻塞弹奏）
   */
  async loadLocalSamples(sampleList, onProgress = null) {
    if (!Array.isArray(sampleList) || sampleList.length === 0) {
      return this.sampleBank.length;
    }
    if (this.sampleBank.length >= sampleList.length) {
      return this.sampleBank.length;
    }
    if (this._loadingPromise) {
      return this._loadingPromise;
    }

    const jobs = sampleList
      .map((item) => ({ midi: noteNameToMidi(item.name), url: item.url }))
      .filter((x) => x.midi !== null && x.url && !this.sampleMap.has(x.midi))
      .sort((a, b) => Math.abs(a.midi - 60) - Math.abs(b.midi - 60));

    if (jobs.length === 0) return this.sampleBank.length;

    this._loadingPromise = (async () => {
      const ctx = this.ensureContext();
      let done = this.sampleMap.size;
      const total = sampleList.length;
      let cursor = 0;
      const concurrency = 6;

      const worker = async () => {
        while (cursor < jobs.length) {
          const idx = cursor++;
          const job = jobs[idx];
          try {
            const res = await fetch(job.url);
            if (!res.ok) continue;
            const arr = await res.arrayBuffer();
            try {
              const buffer = await ctx.decodeAudioData(arr.slice(0));
              this._registerDecodedSample(job.midi, buffer);
            } catch {
              // 若 iOS Safari 在用户首次手势前暂拒解码，则暂存原始字节，首次点击即刻解码
              this._pendingRawBuffers.set(job.midi, arr);
            }
          } catch {
            // 忽略单个文件网络异常
          } finally {
            done += 1;
            if (typeof onProgress === "function") {
              try {
                onProgress(this.sampleMap.size, total);
              } catch {
                // ignore
              }
            }
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()));
      this._loadingPromise = null;
      return this.sampleBank.length;
    })();

    return this._loadingPromise;
  }

  noteOn(midi, velocity = 0.78) {
    if (midi < 21 || midi > 108) return;
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const vel = Math.max(0.08, Math.min(1.0, velocity));

    // 同键重击时柔和收敛最旧一层残响，保留真三角琴自然叠层共鸣而不硬切
    this._softRetriggerVoice(midi);
    this.sustainedNotes.delete(midi);
    if (this._pendingRawBuffers.size > 0) {
      this._flushPendingDecodes();
    }

    const activeProfile = PROFILES[this.profile] || PROFILES.grand_warm;
    if (activeProfile.isSampled && this.samplesLoaded) {
      this._triggerSampleVoice(midi, vel, now);
      return;
    }

    const cfg = activeProfile.isSampled ? PROFILES.grand_warm : activeProfile;
    const freq = midiToFreq(midi, this.tuningA4);
    // 音高越高衰减越快，模拟物理琴弦特性
    const pitchNorm = (midi - 21) / 87;
    const decayTime = (4.1 - pitchNorm * 3.1) * cfg.decayScale;

    const voiceGain = ctx.createGain();
    const peakGain = (0.28 - pitchNorm * 0.06) * Math.pow(vel, 1.35);

    // 柔和低通滤波器：起音瞬间明亮，随后迅速收敛高频
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    const maxCutoff = Math.min(11000, freq * (3.2 + vel * 6.0) * cfg.brightness);
    const sustainCutoff = Math.min(4800, freq * (1.7 + vel * 1.6) * cfg.brightness);
    filter.frequency.setValueAtTime(maxCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, sustainCutoff), now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(Math.max(160, freq * 1.35), now + decayTime);
    filter.Q.value = 0.7;

    // 轻微立体声声像（低音偏左、高音偏右，还原弹琴者视角）
    let outNode = voiceGain;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = (pitchNorm - 0.5) * 0.55;
      voiceGain.connect(panner);
      outNode = panner;
    }
    filter.connect(voiceGain);
    outNode.connect(this.dryGain);
    outNode.connect(this.wetGain);

    // 包络：极快柔和起音 + 自然对数衰减
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(peakGain, now + 0.006);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0004, peakGain * 0.42), now + 0.22);
    voiceGain.gain.exponentialRampToValueAtTime(0.0003, now + decayTime);

    const nodes = [];
    // 1. 主弦基频（三角波更温润）
    const osc1 = ctx.createOscillator();
    osc1.type = "triangle";
    osc1.frequency.setValueAtTime(freq, now);
    osc1.detune.setValueAtTime(-cfg.detuneCents * 0.5, now);
    const g1 = ctx.createGain();
    g1.gain.value = 0.68;
    osc1.connect(g1).connect(filter);
    osc1.start(now);
    nodes.push(osc1);

    // 2. 双弦微失谐（模拟同音琴弦自然丰满拍音）
    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.setValueAtTime(cfg.detuneCents, now);
    const g2 = ctx.createGain();
    g2.gain.value = 0.42;
    osc2.connect(g2).connect(filter);
    osc2.start(now);
    nodes.push(osc2);

    // 3. 二倍频泛音（中低音琴体厚度与清晰度）
    const osc3 = ctx.createOscillator();
    osc3.type = "sine";
    osc3.frequency.setValueAtTime(freq * 2, now);
    osc3.detune.setValueAtTime(1.1, now);
    const g3 = ctx.createGain();
    g3.gain.value = 0.24 * (1 - pitchNorm * 0.45);
    osc3.connect(g3).connect(filter);
    osc3.start(now);
    nodes.push(osc3);

    // 4. 三倍频轻微金属光泽（仅在中等力度以上显现）
    if (freq * 3 < 9500) {
      const osc4 = ctx.createOscillator();
      osc4.type = "sine";
      osc4.frequency.setValueAtTime(freq * 3, now);
      const g4 = ctx.createGain();
      g4.gain.setValueAtTime(0.09 * vel, now);
      g4.gain.exponentialRampToValueAtTime(0.0005, now + 0.35);
      osc4.connect(g4).connect(filter);
      osc4.start(now);
      nodes.push(osc4);
    }

    // 5. 琴槌击弦瞬态噪声
    if (this.noiseBuffer && cfg.hammerGain > 0) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = Math.min(4200, Math.max(450, freq * 2.4));
      bp.Q.value = 1.4;
      const ng = ctx.createGain();
      ng.gain.value = cfg.hammerGain * Math.pow(vel, 1.5);
      noise.connect(bp).connect(ng).connect(voiceGain);
      noise.start(now);
      nodes.push(noise);
    }

    const stopAt = now + decayTime + 0.15;
    nodes.forEach((n) => {
      try {
        n.stop(stopAt);
      } catch {
        // ignore
      }
    });

    const voice = { voiceGain, nodes, released: false };
    this._pushVoice(midi, voice);
  }

  _pushVoice(midi, voice) {
    const list = this.activeVoices.get(midi) || [];
    list.push(voice);
    // 限制单键最多同时叠 3 层残响，兼顾真琴共鸣与性能
    while (list.length > 3) {
      const oldest = list.shift();
      this._fadeOutSingleVoice(oldest, 0.08);
    }
    this.activeVoices.set(midi, list);
  }

  _softRetriggerVoice(midi) {
    const list = this.activeVoices.get(midi);
    if (!list || list.length === 0) return;
    const fadeSec = this.sustainDown ? 0.45 : 0.14;
    for (const v of list) {
      this._fadeOutSingleVoice(v, fadeSec);
    }
    this.activeVoices.set(midi, list.filter((v) => !v.released));
  }

  _triggerSampleVoice(midi, vel, now) {
    const ctx = this.ctx;
    let buffer = this.sampleMap.get(midi);
    let playbackRate = this.tuningA4 / 440;

    if (!buffer) {
      let nearest = this.sampleBank[0];
      let minDiff = Math.abs(midi - nearest.midi);
      for (const s of this.sampleBank) {
        const d = Math.abs(midi - s.midi);
        if (d < minDiff) {
          minDiff = d;
          nearest = s;
        }
      }
      buffer = nearest.buffer;
      playbackRate = Math.pow(2, (midi - nearest.midi) / 12) * (this.tuningA4 / 440);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (Math.abs(playbackRate - 1.0) > 0.0001) {
      src.playbackRate.value = playbackRate;
    }

    // 力度动态低通滤波：轻触温润丝绒，强奏全频段清亮通透
    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = "lowpass";
    toneFilter.frequency.setValueAtTime(1400 + Math.pow(vel, 1.3) * 14500, now);
    toneFilter.Q.value = 0.5;

    // 针对 University of Iowa 施坦威实录电平进行均衡增益校准（柔和压缩器护航防削波）
    const pitchNorm = (midi - 21) / 87;
    const registerComp = 1.0 + (pitchNorm > 0.72 ? (pitchNorm - 0.72) * 0.8 : 0);
    const voiceGain = ctx.createGain();
    const targetGain = 2.45 * registerComp * Math.pow(vel, 1.32);
    voiceGain.gain.setValueAtTime(0.0005, now);
    voiceGain.gain.linearRampToValueAtTime(targetGain, now + 0.004);

    src.connect(toneFilter);
    toneFilter.connect(voiceGain);

    let outNode = voiceGain;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = (pitchNorm - 0.5) * 0.42;
      voiceGain.connect(panner);
      outNode = panner;
    }
    outNode.connect(this.dryGain);
    outNode.connect(this.wetGain);

    src.start(now);
    const voice = { voiceGain, nodes: [src], released: false };
    src.onended = () => {
      voice.released = true;
    };
    this._pushVoice(midi, voice);
  }

  noteOff(midi) {
    // 还原真钢琴物理构造：极高音区（F#6 / MIDI 89 以上）无制音器，自然衰减不截断
    if (midi >= 89) {
      return;
    }
    if (this.sustainDown) {
      if (this.activeVoices.has(midi)) {
        this.sustainedNotes.add(midi);
      }
      return;
    }
    this._releaseVoice(midi, 0.25);
  }

  setSustain(isDown) {
    const next = Boolean(isDown);
    if (this.sustainDown === next) return;
    this.sustainDown = next;
    if (!next) {
      for (const midi of this.sustainedNotes) {
        this._releaseVoice(midi, 0.30);
      }
      this.sustainedNotes.clear();
    }
  }

  _fadeOutSingleVoice(voice, releaseSec) {
    if (!voice || voice.released || !this.ctx) return;
    voice.released = true;
    const now = this.ctx.currentTime;
    try {
      voice.voiceGain.gain.cancelScheduledValues(now);
      const current = Math.max(0.0005, voice.voiceGain.gain.value);
      voice.voiceGain.gain.setValueAtTime(current, now);
      voice.voiceGain.gain.exponentialRampToValueAtTime(0.0002, now + releaseSec);
      voice.nodes.forEach((n) => {
        try {
          n.stop(now + releaseSec + 0.04);
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  }

  _releaseVoice(midi, releaseSec) {
    const list = this.activeVoices.get(midi);
    if (!list || list.length === 0 || !this.ctx) return;
    for (const voice of list) {
      this._fadeOutSingleVoice(voice, releaseSec);
    }
    this.activeVoices.delete(midi);
  }

  playFeedback(type) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(this.masterGain);

    if (type === "correct") {
      // 清脆轻柔的五度微闪烁，不抢钢琴主体音色
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1046.5, now);
      osc.frequency.setValueAtTime(1318.5, now + 0.055);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.08, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (type === "wrong") {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(196, now);
      osc.frequency.exponentialRampToValueAtTime(155, now + 0.16);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.19);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.21);
    }
  }
}
