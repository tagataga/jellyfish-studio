import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_PERFORMANCES, DEMO_STYLES, getSimilarDemos, parseMidiArrayBuffer } from "../web/js/core/demo-repertoire.js";
import {
  PACK_FORMAT,
  PACK_VERSION,
  LOCAL_FAVORITES_PACK_ID,
  LOCAL_FAVORITES_PACK_NAME,
  encodeMidiBase64,
  decodeMidiBase64,
  makePackStyleId,
  makePackTrackKey,
  parseRepertoirePack,
  appendMidiToFavoritesPack,
  buildRepertoireCatalog,
} from "../web/js/core/repertoire-packs.js";

function makeMinimalMidi(note = 60, vel = 96) {
  const track = [0, 0x90, note, vel, 0x60, 0x80, note, 0, 0, 0xff, 0x2f, 0];
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 0x60];
  const len = track.length;
  return Uint8Array.from([
    ...header, 0x4d, 0x54, 0x72, 0x6b,
    len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...track,
  ]);
}

function makeEmptyMidi() {
  const track = [0, 0xff, 0x2f, 0];
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 0x60];
  const len = track.length;
  return Uint8Array.from([
    ...header, 0x4d, 0x54, 0x72, 0x6b,
    len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...track,
  ]);
}

function samplePack() {
  return {
    format: PACK_FORMAT,
    version: PACK_VERSION,
    packId: "family_cinema",
    packName: "家庭私藏",
    tracks: [
      {
        key: "summer_breeze",
        name: "夏日微风",
        composer: "Family Composer",
        composerId: "family_c",
        styleLabel: "家庭私藏",
        form: "character",
        moods: ["明快", "诗意"],
        midiBase64: encodeMidiBase64(makeMinimalMidi(64)),
      },
      {
        key: "autumn_memory",
        name: "秋日追忆",
        composer: "Family Composer",
        composerId: "family_c",
        styleLabel: "家庭私藏",
        form: "character",
        moods: ["温柔", "追忆"],
        midiBase64: encodeMidiBase64(makeMinimalMidi(67)),
      },
    ],
  };
}

test("parseRepertoirePack validates schema, base64 and playable MIDI tracks", () => {
  const normalized = parseRepertoirePack(JSON.stringify(samplePack()));
  assert.equal(normalized.packId, "family_cinema");
  assert.equal(normalized.tracks.length, 2);
  assert.equal(normalized.tracks[0].era, "家庭私藏 · 本地曲库包");
  assert.deepEqual(decodeMidiBase64(normalized.tracks[0].midiBase64), makeMinimalMidi(64));

  assert.throws(() => parseRepertoirePack("not json"), /JSON/);
  assert.throws(() => parseRepertoirePack({ ...samplePack(), format: "wrong" }), /格式/);
  assert.throws(() => parseRepertoirePack({ ...samplePack(), version: 2 }), /版本/);
  assert.throws(() => parseRepertoirePack({ ...samplePack(), packId: "../bad" }), /packId/);
  assert.throws(() => parseRepertoirePack({
    ...samplePack(),
    tracks: [samplePack().tracks[0], samplePack().tracks[0]],
  }), /重复/);
  assert.throws(() => parseRepertoirePack({
    ...samplePack(),
    tracks: [{ key: "empty", name: "空曲", midiBase64: encodeMidiBase64(makeEmptyMidi()) }],
  }), /可演奏音符/);
  assert.throws(() => parseRepertoirePack({
    ...samplePack(),
    tracks: [{ key: "bad", name: "坏曲", midiBase64: "not-valid-base64!!!" }],
  }), /Base64/);
});

test("appendMidiToFavoritesPack builds and appends immutably with unique keys", () => {
  const first = appendMidiToFavoritesPack(null, { filename: "Summer.mid", midiBytes: makeMinimalMidi(60) });
  assert.equal(first.packId, LOCAL_FAVORITES_PACK_ID);
  assert.equal(first.packName, LOCAL_FAVORITES_PACK_NAME);
  assert.equal(first.tracks.length, 1);
  assert.equal(first.tracks[0].key, "summer");
  assert.equal(first.tracks[0].name, "Summer");

  const second = appendMidiToFavoritesPack(first, { filename: "Summer.midi", midiBytes: makeMinimalMidi(62) });
  assert.equal(first.tracks.length, 1);
  assert.equal(second.tracks.length, 2);
  assert.equal(second.tracks[1].key, "summer_2");

  const cn = appendMidiToFavoritesPack(second, { filename: "天空之城.mid", midiBytes: makeMinimalMidi(65) });
  assert.equal(cn.tracks.length, 3);
  assert.equal(cn.tracks[2].name, "天空之城");
  assert.equal(cn.tracks[2].key, "track");
});

test("buildRepertoireCatalog merges packs without mutating built-in repertoire and supports similarity", () => {
  const builtinCount = Object.keys(DEMO_PERFORMANCES).length;
  const builtinStyles = Object.keys(DEMO_STYLES);
  const pack = parseRepertoirePack(samplePack());
  const catalog = buildRepertoireCatalog([pack]);

  // Built-in constants remain untouched.
  assert.equal(Object.keys(DEMO_PERFORMANCES).length, builtinCount);
  assert.deepEqual(Object.keys(DEMO_STYLES), builtinStyles);

  // Pack style appears right before "all".
  const styleKeys = Object.keys(catalog.styles);
  const packStyle = makePackStyleId(pack.packId);
  assert.equal(styleKeys.at(-1), "all");
  assert.equal(styleKeys.at(-2), packStyle);
  assert.equal(catalog.styles[packStyle], "家庭私藏");
  assert.equal(catalog.getPackByStyle(packStyle)?.count, 2);

  // Filters work cleanly.
  assert.equal(catalog.listByFilter("featured").length, 13);
  assert.equal(catalog.listByFilter(packStyle).length, 2);
  assert.equal(catalog.listByFilter("all").length, builtinCount + 2);

  // MIDI bytes retrieval works for pack tracks and returns null for built-in tracks.
  const k1 = makePackTrackKey(pack.packId, "summer_breeze");
  const k2 = makePackTrackKey(pack.packId, "autumn_memory");
  const bytes = catalog.getMidiBytes(k1);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(parseMidiArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).durationMs > 0);
  assert.equal(catalog.getMidiBytes("ravel_pavane"), null);

  // Similarity ranks same-pack/same-composer first, then cross-bridges into built-in repertoire by moods/form.
  const sim = catalog.getSimilar(k1, { limit: 6 });
  assert.equal(sim.items[0].key, k2);
  assert.ok(sim.items[0].score >= 80);
  assert.ok(sim.items.slice(1).some(x => !x.demo.isExternal));

  // Built-in similarity stays consistent when no pack is loaded.
  const baseCatalog = buildRepertoireCatalog([]);
  assert.deepEqual(baseCatalog.getSimilar("ravel_pavane"), getSimilarDemos("ravel_pavane"));
  assert.deepEqual(catalog.getSimilar("constructor"), { items: [], total: 0, hasMore: false });
});
