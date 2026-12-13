import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ASSET_ROOT, validateIowaAssets } from "../scripts/verify-iowa-assets.mjs";
import { resolveSampleMix } from "../web/js/core/audio-engine.js";

const web = fileURLToPath(new URL("../web/", import.meta.url));
test("release keeps the Iowa inventory, gains and unmodified mf/ff audio alongside cleaned pp", () => {
  const { rows, bytes } = validateIowaAssets(web);
  assert.equal(rows.length, 146);
  assert.equal(bytes, 12_152_193);
  assert.deepEqual(rows.filter(r => r.gainDb).map(r => [r.midi, r.gainDb]), [[27, 6], [33, 8]]);
  assert.equal(rows.filter(r => r.source.method === "historical-recipe+identical-mp3-audio-frames").length, 30);
  assert.equal(rows.filter(r => r.source.method === "iowa-aiff-spectral-v3").length, 28);
  const retained = rows.filter(r => r.layer !== "pp").map(r => r.sha256).join("");
  assert.equal(createHash("sha256").update(retained).digest("hex"), "b9392000248e86a825fcb3fa1836f8dd7bdffc54f122e68f0c98229d368056fe");
});

test("the release rejects substituted bytes even if the file is still present", t => {
  const tempPrefix = path.join(tmpdir(), "jf-iowa-");
  const dir = mkdtempSync(tempPrefix);
  assert.ok(dir.startsWith(tempPrefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const original = readFileSync(path.join(web, ASSET_ROOT, "manifest.json"), "utf8");
  const sample = JSON.parse(original)[0];
  const target = path.join(dir, sample.url);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(path.join(dir, ASSET_ROOT, "manifest.json"), original);
  writeFileSync(target, Buffer.alloc(sample.bytes));
  assert.throws(() => validateIowaAssets(dir), /Approved MP3 bytes differ/);
});

test("the approved pp gain survives the mix", () => {
  const gain = 10 ** (6 / 20);
  const sample = { midi: 27, buffer: {}, sampleGain: gain };
  const result = resolveSampleMix({ pp: [sample], mf: [sample], ff: [] }, 27, 0.25);
  assert.equal(result.mix.find(x => x.layer === "pp").sampleGain, gain);
});
