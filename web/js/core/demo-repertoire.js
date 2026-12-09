/**
 * Jellyfish Studio · 真人钢琴家实录音乐会试听曲库（13 首公开权威 MIDI，来自 ASAP / Piano-e-Competition 数据集）
 * + 纯前端零依赖标准 MIDI (SMF Format 0 / 1) 高精度解析器（支持多轨、Tempo Map、127 级力度与 CC64 延音踏板）
 */

export const DEMO_PERFORMANCES = {
  ravel_pavane: {
    name: "拉威尔 · 悼念公主的帕凡舞曲",
    composer: "Maurice Ravel",
    era: "印象派 · 真人实录完整版",
    midiUrl: "assets/demos/ravel_pavane.mid",
  },
  ravel_ondine: {
    name: "拉威尔 · 夜之幽灵《水妖 Ondine》",
    composer: "Maurice Ravel",
    era: "印象派 · 真人实录完整版",
    midiUrl: "assets/demos/ravel_ondine.mid",
  },
  debussy_reflets: {
    name: "德彪西 · 意象集《水中倒影》",
    composer: "Claude Debussy",
    era: "印象派 · 真人实录完整版",
    midiUrl: "assets/demos/debussy_reflets.mid",
  },
  chopin_ballade_1: {
    name: "肖邦 · 第一叙事曲 Op.23",
    composer: "Frédéric Chopin",
    era: "浪漫派 · 真人实录完整版",
    midiUrl: "assets/demos/chopin_ballade_1.mid",
  },
  chopin_barcarolle: {
    name: "肖邦 · 船歌 Op.60",
    composer: "Frédéric Chopin",
    era: "浪漫派 · 真人实录完整版",
    midiUrl: "assets/demos/chopin_barcarolle.mid",
  },
  chopin_op10_12: {
    name: "肖邦 · 革命练习曲 Op.10 No.12",
    composer: "Frédéric Chopin",
    era: "浪漫派 · 真人实录完整版",
    midiUrl: "assets/demos/chopin_op10_12.mid",
  },
  liszt_campanella: {
    name: "李斯特 · 钟（La Campanella）",
    composer: "Franz Liszt",
    era: "炫技浪漫 · 真人实录完整版",
    midiUrl: "assets/demos/liszt_campanella.mid",
  },
  rach_op23_4: {
    name: "拉赫玛尼诺夫 · D大调前奏曲 Op.23 No.4",
    composer: "Sergei Rachmaninoff",
    era: "晚期浪漫 · 真人实录完整版",
    midiUrl: "assets/demos/rach_op23_4.mid",
  },
  beethoven_op13_2: {
    name: "贝多芬 · 悲怆奏鸣曲第二乐章",
    composer: "Ludwig van Beethoven",
    era: "古典派 · 歌唱性慢板实录",
    midiUrl: "assets/demos/beethoven_op13_2.mid",
  },
  beethoven_op27_3: {
    name: "贝多芬 · 月光奏鸣曲第三乐章",
    composer: "Ludwig van Beethoven",
    era: "古典派 · 暴风雨终曲实录",
    midiUrl: "assets/demos/beethoven_op27_3.mid",
  },
  schubert_op90_3: {
    name: "舒伯特 · 降G大调即兴曲 Op.90 No.3",
    composer: "Franz Schubert",
    era: "早期浪漫 · 真人实录完整版",
    midiUrl: "assets/demos/schubert_op90_3.mid",
  },
  mozart_k331_3: {
    name: "莫扎特 · 土耳其进行曲 K.331",
    composer: "W. A. Mozart",
    era: "古典派 · 真人实录完整版",
    midiUrl: "assets/demos/mozart_k331_3.mid",
  },
  bach_bwv846: {
    name: "巴赫 · 平均律 C大调前奏曲 BWV 846",
    composer: "J. S. Bach",
    era: "巴洛克 · 真人实录完整版",
    midiUrl: "assets/demos/bach_bwv846.mid",
  },
};

/* ==================== 纯前端零依赖标准 MIDI (.mid) 解析器 ==================== */

/**
 * 解析标准 SMF (Format 0 / 1) .mid 文件为按毫秒排列的事件序列
 * 自动裁剪开头超过 0.4s 的多余空白静音，确保一点即响
 * @param {ArrayBuffer} arrayBuffer
 * @returns {{ events: Array<{ms:number, type:'noteon'|'noteoff'|'pedal', midi?:number, velocity?:number, down?:boolean, depth?:number}>, durationMs: number }}
 */
export function parseMidiArrayBuffer(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const len = view.byteLength;
  if (len < 14) throw new Error("MIDI 文件过短");

  const readStr = (off, n) => {
    let s = "";
    for (let i = 0; i < n; i++) s += String.fromCharCode(view.getUint8(off + i));
    return s;
  };
  if (readStr(0, 4) !== "MThd") throw new Error("不是有效的标准 MIDI 文件（缺少 MThd）");

  const headerLen = view.getUint32(4, false);
  const trackCount = view.getUint16(10, false);
  const division = view.getUint16(12, false);
  if (division & 0x8000) throw new Error("暂不支持 SMPTE 时间码 MIDI");
  const tpqn = division || 480;

  let pos = 8 + headerLen;
  const rawTickEvents = [];
  const tempoChanges = [{ tick: 0, usPerQuarter: 500000 }];

  for (let trk = 0; trk < trackCount && pos + 8 <= len; trk++) {
    const chunkId = readStr(pos, 4);
    const chunkLen = view.getUint32(pos + 4, false);
    pos += 8;
    const trkEnd = Math.min(len, pos + chunkLen);
    if (chunkId !== "MTrk") {
      pos = trkEnd;
      continue;
    }

    let tick = 0;
    let runningStatus = 0;

    const readVarLen = () => {
      let val = 0;
      while (pos < trkEnd) {
        const b = view.getUint8(pos++);
        val = (val << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      return val;
    };

    while (pos < trkEnd) {
      tick += readVarLen();
      if (pos >= trkEnd) break;
      let status = view.getUint8(pos);
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos += 1;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        if (pos >= trkEnd) break;
        const metaType = view.getUint8(pos++);
        const metaLen = readVarLen();
        if (metaType === 0x51 && metaLen === 3 && pos + 3 <= trkEnd) {
          const us = (view.getUint8(pos) << 16) | (view.getUint8(pos + 1) << 8) | view.getUint8(pos + 2);
          if (us > 0) tempoChanges.push({ tick, usPerQuarter: us });
        }
        pos += metaLen;
      } else if (status === 0xf0 || status === 0xf7) {
        const sysexLen = readVarLen();
        pos += sysexLen;
      } else {
        const cmd = status & 0xf0;
        const ch = status & 0x0f;
        if (cmd === 0xc0 || cmd === 0xd0) {
          pos += 1;
        } else if (pos + 2 <= trkEnd) {
          const d1 = view.getUint8(pos++);
          const d2 = view.getUint8(pos++);
          if (ch !== 9) {
            if (cmd === 0x90 && d2 > 0) {
              rawTickEvents.push({ tick, type: "noteon", midi: d1, velocity: d2 / 127 });
            } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
              rawTickEvents.push({ tick, type: "noteoff", midi: d1 });
            } else if (cmd === 0xb0 && d1 === 64) {
              rawTickEvents.push({ tick, type: "pedal", down: d2 >= 64, depth: d2 / 127 });
            }
          }
        } else {
          break;
        }
      }
    }
    pos = trkEnd;
  }

  tempoChanges.sort((a, b) => a.tick - b.tick);
  const segs = [];
  let accMs = 0;
  let lastTick = 0;
  let lastUs = 500000;
  for (const tc of tempoChanges) {
    if (tc.tick > lastTick) {
      accMs += ((tc.tick - lastTick) * lastUs) / (tpqn * 1000);
    }
    segs.push({ tick: tc.tick, ms: accMs, usPerQuarter: tc.usPerQuarter });
    lastTick = tc.tick;
    lastUs = tc.usPerQuarter;
  }

  const tickToMs = (t) => {
    let seg = segs[0];
    for (let i = 1; i < segs.length; i++) {
      if (segs[i].tick <= t) seg = segs[i];
      else break;
    }
    return seg.ms + ((t - seg.tick) * seg.usPerQuarter) / (tpqn * 1000);
  };

  rawTickEvents.sort((a, b) => a.tick - b.tick);
  let events = rawTickEvents.map((ev) => ({ ...ev, ms: tickToMs(ev.tick) }));

  // 裁剪开头超过 400ms 的录音准备静音，让曲子 120ms 内干脆起奏
  const firstNote = events.find((e) => e.type === "noteon");
  if (firstNote && firstNote.ms > 400) {
    const trim = firstNote.ms - 120;
    events = events.map((e) => ({ ...e, ms: Math.max(0, e.ms - trim) }));
  }

  const durationMs = events.length > 0 ? events[events.length - 1].ms : 0;
  return { events, durationMs };
}
