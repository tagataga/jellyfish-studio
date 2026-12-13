/**
 * Jellyfish Studio · 真人钢琴家实录音乐会试听曲库（37 首公开权威 MIDI，来自 ASAP / Piano-e-Competition 数据集）
 * + 纯前端零依赖标准 MIDI (SMF Format 0 / 1) 高精度解析器（支持多轨、Tempo Map、127 级力度与 CC64 延音踏板）
 */

export const DEMO_STYLES = {
  featured: "精选",
  impressionist: "印象派",
  romantic: "浪漫派",
  virtuoso: "炫技浪漫",
  late_romantic: "晚期浪漫",
  classical: "古典派",
  baroque: "巴洛克",
  all: "全部",
};

const composers = {
  ravel: "Maurice Ravel",
  debussy: "Claude Debussy",
  chopin: "Frédéric Chopin",
  liszt: "Franz Liszt",
  rach: "Sergei Rachmaninoff",
  beethoven: "Ludwig van Beethoven",
  schubert: "Franz Schubert",
  mozart: "W. A. Mozart",
  bach: "J. S. Bach",
  schumann: "Robert Schumann",
  brahms: "Johannes Brahms",
  scriabin: "Alexander Scriabin",
  glinka: "Mikhail Glinka",
  haydn: "Joseph Haydn",
};

function performance(key, name, composerId, style, form, moods, featured = false, era) {
  const styleLabel = DEMO_STYLES[style];
  return [key, {
    name, composer: composers[composerId], composerId, style, styleLabel, form, moods, featured,
    era: era ?? `${styleLabel} · 真人实录完整版`,
    midiUrl: `assets/demos/${key}.mid`,
  }];
}

// 定义顺序也用于推荐同分时的稳定排序。
export const DEMO_PERFORMANCES = Object.fromEntries([
  performance("ravel_pavane", "拉威尔 · 悼念公主的帕凡舞曲", "ravel", "impressionist", "dance", ["典雅", "追忆"], true),
  performance("ravel_ondine", "拉威尔 · 夜之幽灵《水妖 Ondine》", "ravel", "impressionist", "character", ["水景", "梦幻"], true),
  performance("debussy_reflets", "德彪西 · 意象集《水中倒影》", "debussy", "impressionist", "character", ["水景", "诗意"], true),
  performance("chopin_ballade_1", "肖邦 · 第一叙事曲 Op.23", "chopin", "romantic", "ballade", ["叙事", "激昂"], true),
  performance("chopin_barcarolle", "肖邦 · 船歌 Op.60", "chopin", "romantic", "character", ["水景", "歌唱"], true),
  performance("chopin_op10_12", "肖邦 · 革命练习曲 Op.10 No.12", "chopin", "virtuoso", "etude", ["激昂", "风暴"], true, "浪漫派 · 真人实录完整版"),
  performance("liszt_campanella", "李斯特 · 钟（La Campanella）", "liszt", "virtuoso", "etude", ["灵动", "辉煌"], true),
  performance("rach_op23_4", "拉赫玛尼诺夫 · D大调前奏曲 Op.23 No.4", "rach", "late_romantic", "prelude", ["歌唱", "温柔"], true),
  performance("beethoven_op13_2", "贝多芬 · 悲怆奏鸣曲第二乐章", "beethoven", "classical", "sonata", ["歌唱", "温柔"], true, "古典派 · 歌唱性慢板实录"),
  performance("beethoven_op27_3", "贝多芬 · 月光奏鸣曲第三乐章", "beethoven", "classical", "sonata", ["风暴", "激昂"], true, "古典派 · 暴风雨终曲实录"),
  performance("schubert_op90_3", "舒伯特 · 降G大调即兴曲 Op.90 No.3", "schubert", "romantic", "impromptu", ["歌唱", "诗意"], true, "早期浪漫 · 真人实录完整版"),
  performance("mozart_k331_3", "莫扎特 · 土耳其进行曲 K.331", "mozart", "classical", "dance", ["灵动", "明快"], true),
  performance("bach_bwv846", "巴赫 · 平均律 C大调前奏曲 BWV 846", "bach", "baroque", "prelude", ["宁静", "流动"], true),
  performance("ravel_barque", "拉威尔 · 镜《海上孤舟》", "ravel", "impressionist", "character", ["水景", "诗意"]),
  performance("ravel_alborada", "拉威尔 · 镜《小丑的晨歌》", "ravel", "impressionist", "character", ["灵动", "舞曲"]),
  performance("debussy_pour_le_piano_1", "德彪西 · 《为钢琴而作》前奏曲", "debussy", "impressionist", "prelude", ["流动", "辉煌"]),
  performance("chopin_ballade_4", "肖邦 · 第四叙事曲 Op.52", "chopin", "romantic", "ballade", ["叙事", "追忆"]),
  performance("chopin_berceuse", "肖邦 · 摇篮曲 Op.57", "chopin", "romantic", "character", ["温柔", "宁静"]),
  performance("chopin_op10_3", "肖邦 · 离别练习曲 Op.10 No.3", "chopin", "romantic", "etude", ["歌唱", "追忆"]),
  performance("schubert_op90_4", "舒伯特 · 降A大调即兴曲 Op.90 No.4", "schubert", "romantic", "impromptu", ["灵动", "流动"]),
  performance("schumann_arabeske", "舒曼 · 阿拉伯风格曲 Op.18", "schumann", "romantic", "character", ["诗意", "温柔"]),
  performance("brahms_op118_2", "勃拉姆斯 · A大调间奏曲 Op.118 No.2", "brahms", "romantic", "character", ["温柔", "追忆"]),
  performance("chopin_op25_11", "肖邦 · 冬风练习曲 Op.25 No.11", "chopin", "virtuoso", "etude", ["风暴", "流动"]),
  performance("chopin_polonaise_53", "肖邦 · 英雄波兰舞曲 Op.53", "chopin", "virtuoso", "dance", ["辉煌", "激昂"]),
  performance("liszt_gondoliera", "李斯特 · 威尼斯船歌（巡礼之年）", "liszt", "romantic", "character", ["水景", "歌唱"]),
  performance("liszt_s145_2", "李斯特 · 侏儒之舞 S.145 No.2", "liszt", "virtuoso", "etude", ["灵动", "梦幻"]),
  performance("liszt_mephisto", "李斯特 · 第一梅菲斯特圆舞曲", "liszt", "virtuoso", "dance", ["舞曲", "炽烈"]),
  performance("rach_op23_6", "拉赫玛尼诺夫 · 降E大调前奏曲 Op.23 No.6", "rach", "late_romantic", "prelude", ["流动", "歌唱"]),
  performance("rach_op32_5", "拉赫玛尼诺夫 · G大调前奏曲 Op.32 No.5", "rach", "late_romantic", "prelude", ["宁静", "诗意"]),
  performance("scriabin_op8_11", "斯克里亚宾 · 降B小调练习曲 Op.8 No.11", "scriabin", "late_romantic", "etude", ["追忆", "歌唱"]),
  performance("glinka_lark", "格林卡 / 巴拉基列夫 · 云雀", "glinka", "late_romantic", "character", ["歌唱", "诗意"]),
  performance("beethoven_op13_3", "贝多芬 · 悲怆奏鸣曲第三乐章", "beethoven", "classical", "sonata", ["激昂", "灵动"]),
  performance("beethoven_op31_2_3", "贝多芬 · 暴风雨奏鸣曲第三乐章", "beethoven", "classical", "sonata", ["风暴", "流动"]),
  performance("mozart_k475", "莫扎特 · C小调幻想曲 K.475", "mozart", "classical", "fantasy", ["戏剧", "叙事"]),
  performance("haydn_hob49_1", "海顿 · 降E大调奏鸣曲 Hob.XVI:49 第一乐章", "haydn", "classical", "sonata", ["典雅", "明快"]),
  performance("bach_bwv846_fugue", "巴赫 · 平均律 C大调赋格 BWV 846", "bach", "baroque", "fugue", ["庄重", "沉思"]),
  performance("bach_italian", "巴赫 · 意大利协奏曲 BWV 971", "bach", "baroque", "concerto", ["明快", "辉煌"]),
]);

export function listDemosByFilter(filterId) {
  return Object.entries(DEMO_PERFORMANCES).filter(([, demo]) =>
    filterId === "all" || (filterId === "featured" ? demo.featured : demo.style === filterId));
}

const relatedStyles = [
  ["impressionist", "romantic"], ["virtuoso", "romantic"],
  ["virtuoso", "late_romantic"], ["late_romantic", "romantic"],
  ["classical", "romantic"], ["classical", "baroque"],
];

function recommendationReason(sameComposer, sameStyle, sharedMood, related, sameForm, label) {
  if (sameComposer) return sameForm ? "同作曲家·同体裁" : "同作曲家";
  if (sameStyle) return `同流派·${label}`;
  if (sharedMood) return `同气质·${sharedMood}`;
  if (related) return label.length <= 3 ? `相近流派·${label}` : `相近·${label}`;
  return "同体裁";
}

export function getSimilarDemos(demoKey, { offset = 0, limit = 4, excludeKeys = [] } = {}) {
  if (!Object.hasOwn(DEMO_PERFORMANCES, demoKey)) return { items: [], total: 0, hasMore: false };
  const source = DEMO_PERFORMANCES[demoKey];
  const excluded = new Set([demoKey, ...excludeKeys]);
  const ranked = [];
  for (const [key, demo] of Object.entries(DEMO_PERFORMANCES)) {
    if (excluded.has(key)) continue;
    const sameComposer = source.composerId === demo.composerId;
    const sameStyle = source.style === demo.style;
    const related = !sameStyle && relatedStyles.some(pair => pair.includes(source.style) && pair.includes(demo.style));
    const shared = source.moods.filter(mood => demo.moods.includes(mood));
    const sameForm = source.form === demo.form;
    const score = (sameComposer ? 50 : 0) + (sameStyle ? 30 : related ? 14 : 0)
      + shared.length * 10 + (sameForm ? 6 : 0);
    if (!score) continue;
    const reason = recommendationReason(sameComposer, sameStyle, shared[0], related, sameForm, demo.styleLabel);
    ranked.push({ key, demo, score, reason, sameComposer, sameStyle });
  }
  ranked.sort((a, b) => b.score - a.score || b.sameComposer - a.sameComposer || b.sameStyle - a.sameStyle);
  const total = ranked.length;
  const items = ranked.slice(offset, offset + limit).map(({ key, demo, score, reason }) => ({ key, demo, score, reason }));
  return { items, total, hasMore: offset + items.length < total };
}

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
