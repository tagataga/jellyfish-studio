import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import {
  DEMO_PERFORMANCES, DEMO_STYLES, listDemosByFilter, getSimilarDemos, parseMidiArrayBuffer,
} from "../web/js/core/demo-repertoire.js";

const web = new URL("../web/", import.meta.url);
const entries = Object.entries(DEMO_PERFORMANCES);
const allSimilar = key => getSimilarDemos(key, { limit: entries.length }).items;

test("37 performances match the offline cache, disk and playable MIDI data", async () => {
  assert.equal(entries.length, 37);
  const urls = entries.map(([key, demo]) => {
    assert.equal(demo.midiUrl, `assets/demos/${key}.mid`);
    assert.equal(demo.styleLabel, DEMO_STYLES[demo.style]);
    assert.ok(demo.composerId && demo.composer && demo.name && demo.era && demo.form);
    assert.ok(demo.moods.length >= 1 && demo.moods.length <= 2);
    return demo.midiUrl;
  }).sort();
  const sw = await readFile(new URL("sw.js", web), "utf8");
  const assets = JSON.parse(sw.match(/const DEMO_ASSETS = (\[[^\]]+\]);/)[1]);
  assert.deepEqual(assets.sort(), urls);
  const files = await readdir(new URL("assets/demos/", web));
  assert.deepEqual(files.filter(f => f.endsWith(".mid")).map(f => "assets/demos/" + f).sort(), urls);
  for (const url of urls) {
    const bytes = await readFile(new URL(url, web));
    const { events, durationMs } = parseMidiArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    assert.ok(durationMs > 0 && events.some(e => e.type === "noteon" && e.velocity > 0), url);
  }
});

test("filters retain the original selection and partition all pieces by style", () => {
  assert.deepEqual(listDemosByFilter("featured").map(([key]) => key), [
    "ravel_pavane", "ravel_ondine", "debussy_reflets", "chopin_ballade_1", "chopin_barcarolle",
    "chopin_op10_12", "liszt_campanella", "rach_op23_4", "beethoven_op13_2", "beethoven_op27_3",
    "schubert_op90_3", "mozart_k331_3", "bach_bwv846",
  ]);
  assert.deepEqual(listDemosByFilter("all"), entries);
  const styles = { impressionist: 6, romantic: 10, virtuoso: 6, late_romantic: 5, classical: 7, baroque: 3 };
  for (const [style, size] of Object.entries(styles)) {
    assert.equal(listDemosByFilter(style).length, size);
    assert.ok(listDemosByFilter(style).every(([, demo]) => demo.style === style));
  }
  assert.deepEqual(listDemosByFilter("missing"), []);
});

test("weighted similarity preserves ties, symmetric relationships and form-only explanations", () => {
  const first = getSimilarDemos("ravel_pavane").items;
  assert.deepEqual(first.map(x => [x.key, x.score]), [
    ["ravel_ondine", 80], ["ravel_barque", 80], ["ravel_alborada", 80], ["debussy_reflets", 30],
  ]);
  const score = (a, b) => allSimilar(a).find(x => x.key === b)?.score;
  assert.equal(score("ravel_barque", "debussy_reflets"), 56);
  assert.equal(score("ravel_pavane", "chopin_ballade_1"), 14);
  assert.equal(score("chopin_ballade_1", "ravel_pavane"), 14);
  assert.equal(score("ravel_pavane", "bach_bwv846_fugue"), undefined);
  const prelude = allSimilar("bach_bwv846").find(x => x.key === "rach_op23_4");
  assert.equal(prelude.score, 6);
  assert.equal(prelude.reason, "同体裁");
});

test("every pivot supports consistent pagination, exclusion and short reasons", () => {
  for (const [key] of entries) {
    const ranked = allSimilar(key);
    assert.ok(ranked.length >= 4);
    assert.ok(ranked.every((x, i) => x.key !== key && x.score > 0 && (!i || x.score <= ranked[i - 1].score)));
    assert.ok(ranked.every(x => x.reason.length > 0 && x.reason.length <= 8));
    assert.equal(new Set(ranked.map(x => x.key)).size, ranked.length);
    for (let offset = 0; offset <= ranked.length + 3; offset += 4) {
      assert.deepEqual(getSimilarDemos(key, { offset }), {
        items: ranked.slice(offset, offset + 4), total: ranked.length, hasMore: offset + 4 < ranked.length,
      });
    }
    assert.deepEqual(getSimilarDemos(key, { excludeKeys: [ranked[0].key], limit: 2 }).items, ranked.slice(1, 3));
  }
  for (const key of ["missing", "constructor"]) {
    assert.deepEqual(getSimilarDemos(key), { items: [], total: 0, hasMore: false });
  }
});
