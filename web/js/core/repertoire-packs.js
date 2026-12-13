/**
 * Jellyfish Studio · 本地曲库扩展包（.jfpack.json）纯核心层模块
 * 负责扩展包校验、Base64 MIDI 编解码、单曲收藏组装，以及与内置曲库的无污染合并与相似推荐。
 * 零 DOM、零 IndexedDB、零网络请求。
 */
import { DEMO_PERFORMANCES, DEMO_STYLES, parseMidiArrayBuffer } from "./demo-repertoire.js";

export const PACK_FORMAT = "jellyfish-repertoire-pack";
export const PACK_VERSION = 1;
export const LOCAL_FAVORITES_PACK_ID = "local_favorites";
export const LOCAL_FAVORITES_PACK_NAME = "本地收藏";

const PACK_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const TRACK_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_PACK_TRACKS = 100;

const RELATED_STYLES = [
  ["impressionist", "romantic"], ["virtuoso", "romantic"],
  ["virtuoso", "late_romantic"], ["late_romantic", "romantic"],
  ["classical", "romantic"], ["classical", "baroque"],
];

export function makePackStyleId(packId) {
  return `pack:${packId}`;
}

export function makePackTrackKey(packId, trackKey) {
  return `pack:${packId}:${trackKey}`;
}

export function decodeMidiBase64(base64) {
  if (typeof base64 !== "string") throw new Error("MIDI Base64 内容缺失");
  const cleaned = base64.replace(/\s+/g, "");
  if (!cleaned || cleaned.length % 4 === 1 || !BASE64_RE.test(cleaned)) {
    throw new Error("MIDI Base64 格式无效");
  }
  let binary;
  try {
    binary = atob(cleaned);
  } catch {
    throw new Error("MIDI Base64 解码失败");
  }
  if (!binary.length) throw new Error("MIDI 数据为空");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeMidiBase64(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.length) throw new Error("MIDI 数据为空");
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function assertPlayableMidi(bytes, label) {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  let parsed;
  try {
    parsed = parseMidiArrayBuffer(buffer);
  } catch (err) {
    throw new Error(`曲目「${label}」MIDI 解析失败：${err.message}`);
  }
  if (!(parsed.durationMs > 0) || !parsed.events.some(e => e.type === "noteon" && e.velocity > 0)) {
    throw new Error(`曲目「${label}」不包含可演奏音符`);
  }
  return parsed;
}

function cleanText(value, fallback, maxLen) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

export function parseRepertoirePack(raw) {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("扩展包不是合法的 JSON 文件");
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("扩展包根节点必须为对象");
  }
  if (data.format !== PACK_FORMAT) {
    throw new Error(`不支持的扩展包格式（需要 ${PACK_FORMAT}）`);
  }
  if (data.version !== PACK_VERSION) {
    throw new Error(`不支持的扩展包版本（需要 v${PACK_VERSION}）`);
  }

  const packId = typeof data.packId === "string" ? data.packId.trim() : "";
  if (!PACK_ID_RE.test(packId)) {
    throw new Error("扩展包 packId 无效（仅支持小写字母、数字、_ 或 -）");
  }
  const packName = cleanText(data.packName, "", 24);
  if (!packName) throw new Error("扩展包名称不能为空");

  if (!Array.isArray(data.tracks) || data.tracks.length === 0) {
    throw new Error("扩展包曲目列表不能为空");
  }
  if (data.tracks.length > MAX_PACK_TRACKS) {
    throw new Error(`单个扩展包最多包含 ${MAX_PACK_TRACKS} 首曲目`);
  }

  const seenKeys = new Set();
  const tracks = [];
  for (let i = 0; i < data.tracks.length; i++) {
    const item = data.tracks[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`第 ${i + 1} 首曲目格式无效`);
    }
    const key = typeof item.key === "string" ? item.key.trim() : "";
    if (!TRACK_KEY_RE.test(key)) {
      throw new Error(`第 ${i + 1} 首曲目 key 无效`);
    }
    if (seenKeys.has(key)) {
      throw new Error(`扩展包内存在重复曲目 key：${key}`);
    }
    seenKeys.add(key);

    const name = cleanText(item.name, "", 80);
    if (!name) throw new Error(`曲目 ${key} 缺少曲名`);

    const cleanedB64 = typeof item.midiBase64 === "string" ? item.midiBase64.replace(/\s+/g, "") : "";
    const bytes = decodeMidiBase64(cleanedB64);
    assertPlayableMidi(bytes, name);

    const styleLabel = cleanText(item.styleLabel, packName, 16);
    const composer = cleanText(item.composer, packName, 48);
    const rawComposerId = typeof item.composerId === "string" ? item.composerId.trim() : "";
    const composerId = TRACK_KEY_RE.test(rawComposerId) ? rawComposerId : `pack:${packId}`;
    const rawForm = typeof item.form === "string" ? item.form.trim() : "";
    const form = TRACK_KEY_RE.test(rawForm) ? rawForm : "character";
    const moods = Array.isArray(item.moods)
      ? [...new Set(item.moods.map(m => cleanText(m, "", 10)).filter(Boolean))].slice(0, 3)
      : [];
    const era = cleanText(item.era, `${styleLabel} · 本地曲库包`, 48);

    tracks.push({ key, name, composer, composerId, styleLabel, form, moods, era, midiBase64: cleanedB64 });
  }

  return { format: PACK_FORMAT, version: PACK_VERSION, packId, packName, tracks };
}

function slugifyFilename(filename) {
  const stem = String(filename || "").replace(/\.midi?$/i, "").trim();
  const ascii = stem.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
  return ascii && /^[a-z0-9]/.test(ascii) ? ascii : "track";
}

export function appendMidiToFavoritesPack(existingPack, { filename, midiBytes }) {
  const bytes = midiBytes instanceof Uint8Array ? midiBytes : new Uint8Array(midiBytes);
  const displayName = cleanText(String(filename || "").replace(/\.midi?$/i, ""), "本地 MIDI", 80);
  assertPlayableMidi(bytes, displayName);

  const prevTracks = Array.isArray(existingPack?.tracks) ? existingPack.tracks.map(t => ({ ...t })) : [];
  const used = new Set(prevTracks.map(t => t.key));
  const baseKey = slugifyFilename(filename);
  let key = baseKey;
  let seq = 2;
  while (used.has(key)) {
    const suffix = `_${seq++}`;
    key = `${baseKey.slice(0, 64 - suffix.length)}${suffix}`;
  }

  const nextTrack = {
    key,
    name: displayName,
    composer: LOCAL_FAVORITES_PACK_NAME,
    composerId: `pack:${LOCAL_FAVORITES_PACK_ID}`,
    styleLabel: LOCAL_FAVORITES_PACK_NAME,
    form: "character",
    moods: [],
    era: "本地收藏 · 离线 MIDI",
    midiBase64: encodeMidiBase64(bytes),
  };

  return parseRepertoirePack({
    format: PACK_FORMAT,
    version: PACK_VERSION,
    packId: LOCAL_FAVORITES_PACK_ID,
    packName: LOCAL_FAVORITES_PACK_NAME,
    tracks: [...prevTracks, nextTrack],
  });
}

function recommendationReason(sameComposer, sameStyle, sharedMood, related, sameForm, label) {
  if (sameComposer) return sameForm ? "同作曲家·同体裁" : "同作曲家";
  if (sameStyle) return label.length <= 4 ? `同流派·${label}` : label.slice(0, 8);
  if (sharedMood) return `同气质·${sharedMood}`;
  if (related) return label.length <= 3 ? `相近流派·${label}` : `相近·${label}`;
  return "同体裁";
}

export function buildRepertoireCatalog(rawPacks = []) {
  const performances = { ...DEMO_PERFORMANCES };
  const midiBase64Map = new Map();
  const packSummaries = [];
  const packByStyle = new Map();

  const deduped = new Map();
  for (const pack of rawPacks) {
    if (!pack || typeof pack !== "object" || !PACK_ID_RE.test(pack.packId || "")) continue;
    deduped.set(pack.packId, pack);
  }

  for (const pack of deduped.values()) {
    const styleId = makePackStyleId(pack.packId);
    let count = 0;
    for (const track of pack.tracks || []) {
      const fullKey = makePackTrackKey(pack.packId, track.key);
      performances[fullKey] = {
        name: track.name,
        composer: track.composer || pack.packName,
        composerId: track.composerId || `pack:${pack.packId}`,
        style: styleId,
        styleLabel: track.styleLabel || pack.packName,
        form: track.form || "character",
        moods: Array.isArray(track.moods) ? [...track.moods] : [],
        featured: false,
        era: track.era || `${pack.packName} · 本地曲库包`,
        packId: pack.packId,
        isExternal: true,
      };
      midiBase64Map.set(fullKey, track.midiBase64);
      count++;
    }
    if (count > 0) {
      const summary = { packId: pack.packId, packName: pack.packName, styleId, count };
      packSummaries.push(summary);
      packByStyle.set(styleId, summary);
    }
  }

  const styles = {};
  for (const [id, label] of Object.entries(DEMO_STYLES)) {
    if (id === "all") continue;
    styles[id] = label;
  }
  for (const summary of packSummaries) {
    styles[summary.styleId] = summary.packName;
  }
  styles.all = DEMO_STYLES.all;

  const listByFilter = filterId => Object.entries(performances).filter(([, demo]) =>
    filterId === "all" || (filterId === "featured" ? demo.featured : demo.style === filterId)
  );

  const getSimilar = (demoKey, { offset = 0, limit = 4, excludeKeys = [] } = {}) => {
    if (!Object.hasOwn(performances, demoKey)) return { items: [], total: 0, hasMore: false };
    const source = performances[demoKey];
    const excluded = new Set([demoKey, ...excludeKeys]);
    const ranked = [];
    for (const [key, demo] of Object.entries(performances)) {
      if (excluded.has(key)) continue;
      const sameComposer = source.composerId === demo.composerId;
      const sameStyle = source.style === demo.style;
      const related = !sameStyle && RELATED_STYLES.some(pair => pair.includes(source.style) && pair.includes(demo.style));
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
  };

  return {
    performances,
    styles,
    packs: packSummaries,
    getPackByStyle: styleId => packByStyle.get(styleId) ?? null,
    getMidiBytes: key => (midiBase64Map.has(key) ? decodeMidiBase64(midiBase64Map.get(key)) : null),
    listByFilter,
    getSimilar,
  };
}
