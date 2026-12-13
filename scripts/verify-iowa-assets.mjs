import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const ASSET_ROOT = "assets/samples/v3-iowa-clean";
export const MAX_SAMPLE_BYTES = 13_000_000;
const mf = Array.from({ length: 88 }, (_, i) => i + 21);
const ff = mf.filter(n => (n - 21) % 3 === 0);
const pp = [22, ...ff.filter(n => ![21, 96, 99].includes(n))];
const labels = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const name = midi => labels[midi % 12] + (Math.floor(midi / 12) - 1);
const hash = value => createHash("sha256").update(value).digest("hex");
const isHash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

export function validateIowaAssets(webRoot) {
  requireValue(!existsSync(path.join(webRoot, "assets/samples/v1")), "Retired mono v1 must not be included in the Iowa release");
  const dir = path.join(webRoot, ASSET_ROOT);
  const rows = JSON.parse(readFileSync(path.join(dir, "manifest.json"), "utf8"));
  requireValue(Array.isArray(rows) && rows.length === 146, "Expected exactly 146 Iowa manifest entries");
  const expected = new Map(Object.entries({pp, mf, ff}).flatMap(([layer, notes]) =>
    notes.map(midi => [`${ASSET_ROOT}/${layer}/${name(midi)}.mp3`, {layer, midi}])));
  let bytes = 0;
  for (const row of rows) {
    const key = expected.get(row?.url);
    requireValue(key && key.layer === row.layer && key.midi === row.midi && name(key.midi) === row.name,
      `Unexpected or duplicate sample: ${row?.url}`);
    expected.delete(row.url);
    const gain = row.layer === "pp" ? {27: 6, 33: 8}[row.midi] : undefined;
    requireValue(row.gainDb === gain, `Approved pp gain differs: ${row.url}`);
    const p = row.source;
    const shift = p?.pitchShiftSemitones;
    requireValue(Number.isInteger(shift) && Math.abs(shift) <= 3 && (row.layer === "mf" || shift === 0),
      `Invalid source pitch: ${row.url}`);
    const sourceUrl = new URL(p.url);
    const master = `Piano.${row.layer}.${name(row.midi - shift)}.aiff`;
    requireValue(sourceUrl.origin === "https://theremin.music.uiowa.edu" && !sourceUrl.username && !sourceUrl.password &&
      !sourceUrl.search && !sourceUrl.hash &&
      decodeURIComponent(sourceUrl.pathname) === `/sound files/MIS/Piano_Other/piano/${master}` &&
      p.file === master && isHash(p.sha256), `Invalid Iowa provenance: ${row.url}`);
    requireValue(row.layer === "mf"
      ? p.method === "historical-build-record+output-sha256" && Number.isFinite(p.startTrimMs) && p.startTrimMs >= 0
      : row.layer === "pp"
      ? p.method === "iowa-aiff-spectral-v3" && Number.isInteger(p.startFrame) && p.startFrame >= 0 && Number.isFinite(p.encodingGainDb)
      : p.method === "historical-recipe+identical-mp3-audio-frames" && p.audioFrames === 178,
      `Missing provenance evidence: ${row.url}`);
    const audio = readFileSync(path.join(webRoot, row.url));
    requireValue(audio.length > 0 && row.bytes === audio.length && isHash(row.sha256) && hash(audio) === row.sha256,
      `Approved MP3 bytes differ: ${row.url}`);
    bytes += audio.length;
  }
  requireValue(expected.size === 0, "Missing manifest entries");
  requireValue(bytes <= MAX_SAMPLE_BYTES, `Sample bank exceeds ${MAX_SAMPLE_BYTES} bytes: ${bytes}`);
  const disk = readdirSync(dir, {recursive: true, withFileTypes: true})
    .filter(e => /\.mp3$/i.test(e.name));
  requireValue(disk.length === rows.length && disk.every(e => e.isFile()), "Disk/manifest MP3 inventory differs");
  return { rows, bytes };
}
