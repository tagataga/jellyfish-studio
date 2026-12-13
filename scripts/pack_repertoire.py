"""将本地 .mid / .midi 文件打包为 Jellyfish Studio 可离线导入的单文件扩展包（.jfpack.json）。

纯 Python 标准库实现，不内置任何版权曲目；仅用于个人合法收藏/自制 MIDI 的本地整理。

示例 1（零配置目录打包）：
    python scripts/pack_repertoire.py --dir "C:\\Music\\my-midis" --pack-id my_album --name "我的专辑" -o my_album.jfpack.json

示例 2（带中文曲名与气质标签的清单打包）：
    python scripts/pack_repertoire.py --manifest "C:\\Music\\my-midis\\manifest.json" -o my_album.jfpack.json
"""

from __future__ import annotations

import argparse
import base64
import json
import re
import sys
from pathlib import Path

PACK_FORMAT = "jellyfish-repertoire-pack"
PACK_VERSION = 1
PACK_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
TRACK_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
MAX_TRACKS = 100


def valid_midi(data: bytes) -> bool:
    if len(data) < 14 or not data.startswith(b"MThd\x00\x00\x00\x06"):
        return False
    offset = 14
    tracks = int.from_bytes(data[10:12], "big")
    for _ in range(tracks):
        if offset + 8 > len(data) or data[offset : offset + 4] != b"MTrk":
            return False
        offset += 8 + int.from_bytes(data[offset + 4 : offset + 8], "big")
    return tracks > 0 and offset == len(data)


def slugify_stem(stem: str, index: int) -> str:
    ascii_key = re.sub(r"[^a-z0-9]+", "_", stem.lower()).strip("_")[:48]
    if ascii_key and re.match(r"^[a-z0-9]", ascii_key):
        return ascii_key
    return f"track_{index}"


def unique_key(base: str, used: set[str]) -> str:
    key = base
    seq = 2
    while key in used:
        suffix = f"_{seq}"
        key = f"{base[: 64 - len(suffix)]}{suffix}"
        seq += 1
    used.add(key)
    return key


def normalize_moods(raw: object) -> list[str]:
    if isinstance(raw, str):
        items = [x.strip() for x in re.split(r"[,，、/]", raw)]
    elif isinstance(raw, list):
        items = [str(x).strip() for x in raw]
    else:
        return []
    out: list[str] = []
    for item in items:
        if item and item not in out:
            out.append(item[:10])
        if len(out) >= 3:
            break
    return out


def encode_midi_file(path: Path) -> str:
    if not path.is_file():
        raise FileNotFoundError(f"找不到 MIDI 文件：{path}")
    data = path.read_bytes()
    if not valid_midi(data):
        raise ValueError(f"不是有效的标准 SMF MIDI 文件：{path}")
    return base64.b64encode(data).decode("ascii")


def build_from_dir(args: argparse.Namespace) -> dict:
    src_dir = Path(args.dir)
    if not src_dir.is_dir():
        raise FileNotFoundError(f"目录不存在：{src_dir}")
    pack_id = (args.pack_id or "").strip()
    pack_name = (args.name or "").strip()
    if not PACK_ID_RE.match(pack_id):
        raise ValueError("--pack-id 必填且仅支持小写字母、数字、_ 或 -（最长 48 位）")
    if not pack_name or len(pack_name) > 24:
        raise ValueError("--name 必填且长度需在 1..24 字以内")

    midi_files = sorted(
        [p for p in src_dir.iterdir() if p.is_file() and p.suffix.lower() in {".mid", ".midi"}],
        key=lambda p: p.name.lower(),
    )
    if not midi_files:
        raise ValueError(f"目录中未找到 .mid / .midi 文件：{src_dir}")
    if len(midi_files) > MAX_TRACKS:
        raise ValueError(f"单个扩展包最多包含 {MAX_TRACKS} 首曲目，当前找到 {len(midi_files)} 首")

    composer = (args.composer or pack_name).strip()[:48]
    composer_id = (args.composer_id or f"pack_{pack_id}").strip()
    if not TRACK_KEY_RE.match(composer_id):
        composer_id = slugify_stem(composer_id, 1)
    moods = normalize_moods(args.moods)
    used_keys: set[str] = set()
    tracks: list[dict] = []

    for idx, path in enumerate(midi_files, start=1):
        key = unique_key(slugify_stem(path.stem, idx), used_keys)
        tracks.append(
            {
                "key": key,
                "name": path.stem.strip()[:80] or key,
                "composer": composer,
                "composerId": composer_id,
                "styleLabel": pack_name[:16],
                "form": "character",
                "moods": moods,
                "era": f"{pack_name} · 本地曲库包",
                "midiBase64": encode_midi_file(path),
            }
        )

    return {
        "format": PACK_FORMAT,
        "version": PACK_VERSION,
        "packId": pack_id,
        "packName": pack_name,
        "tracks": tracks,
    }


def build_from_manifest(manifest_path: Path) -> dict:
    if not manifest_path.is_file():
        raise FileNotFoundError(f"清单文件不存在：{manifest_path}")
    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError("清单根节点必须是 JSON 对象")

    pack_id = str(raw.get("packId", "")).strip()
    pack_name = str(raw.get("packName", "")).strip()
    if not PACK_ID_RE.match(pack_id):
        raise ValueError("清单 packId 无效（仅支持小写字母、数字、_ 或 -）")
    if not pack_name or len(pack_name) > 24:
        raise ValueError("清单 packName 必填且长度需在 1..24 字以内")

    raw_tracks = raw.get("tracks")
    if not isinstance(raw_tracks, list) or not raw_tracks:
        raise ValueError("清单 tracks 必须为非空数组")
    if len(raw_tracks) > MAX_TRACKS:
        raise ValueError(f"单个扩展包最多包含 {MAX_TRACKS} 首曲目")

    default_composer = str(raw.get("composer", pack_name)).strip()[:48] or pack_name
    default_composer_id = str(raw.get("composerId", "")).strip()
    default_style_label = str(raw.get("styleLabel", pack_name)).strip()[:16] or pack_name[:16]
    base_dir = manifest_path.parent
    used_keys: set[str] = set()
    tracks: list[dict] = []

    for idx, item in enumerate(raw_tracks, start=1):
        if not isinstance(item, dict) or not item.get("file"):
            raise ValueError(f"第 {idx} 首曲目缺少 file 字段")
        midi_path = Path(str(item["file"]))
        if not midi_path.is_absolute():
            midi_path = base_dir / midi_path

        raw_key = str(item.get("key", "")).strip()
        if raw_key:
            if not TRACK_KEY_RE.match(raw_key):
                raise ValueError(f"第 {idx} 首曲目 key 无效：{raw_key}")
            if raw_key in used_keys:
                raise ValueError(f"清单存在重复曲目 key：{raw_key}")
            used_keys.add(raw_key)
            key = raw_key
        else:
            key = unique_key(slugify_stem(midi_path.stem, idx), used_keys)

        name = str(item.get("name", midi_path.stem)).strip()[:80] or key
        composer = str(item.get("composer", default_composer)).strip()[:48] or default_composer
        composer_id = str(item.get("composerId", default_composer_id)).strip()
        if not TRACK_KEY_RE.match(composer_id):
            composer_id = f"pack_{pack_id}"
        style_label = str(item.get("styleLabel", default_style_label)).strip()[:16] or default_style_label
        form = str(item.get("form", "character")).strip()
        if not TRACK_KEY_RE.match(form):
            form = "character"
        moods = normalize_moods(item.get("moods"))
        era = str(item.get("era", f"{style_label} · 本地曲库包")).strip()[:48]

        tracks.append(
            {
                "key": key,
                "name": name,
                "composer": composer,
                "composerId": composer_id,
                "styleLabel": style_label,
                "form": form,
                "moods": moods,
                "era": era,
                "midiBase64": encode_midi_file(midi_path),
            }
        )

    return {
        "format": PACK_FORMAT,
        "version": PACK_VERSION,
        "packId": pack_id,
        "packName": pack_name,
        "tracks": tracks,
    }


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="将本地 MIDI 打包为 Jellyfish Studio 扩展包（.jfpack.json）")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--dir", help="包含 .mid / .midi 文件的本地目录")
    source.add_argument("--manifest", help="包含曲目元数据的本地清单 JSON 文件")
    parser.add_argument("--pack-id", help="扩展包唯一 ID（--dir 模式必填，如 my_album）")
    parser.add_argument("--name", help="扩展包显示名称（--dir 模式必填，如 我的专辑）")
    parser.add_argument("--composer", help="默认作曲家名称（--dir 模式可选）")
    parser.add_argument("--composer-id", help="默认作曲家 slug（--dir 模式可选）")
    parser.add_argument("--moods", help="默认气质标签，逗号分隔，最多 3 个（--dir 模式可选）")
    parser.add_argument("-o", "--output", required=True, help="输出 .jfpack.json 文件路径")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
        pack = build_from_manifest(Path(args.manifest)) if args.manifest else build_from_dir(args)
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(pack, ensure_ascii=False, separators=(",", ":"))
        out_path.write_text(payload, encoding="utf-8", newline="\n")
        print(f"Packed {len(pack['tracks'])} tracks ({len(payload.encode('utf-8')) / 1024:.1f} KB) -> {out_path}")
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
