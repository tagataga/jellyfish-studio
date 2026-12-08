"""Scan and validate the deployed v1 MP3 inventory, then write its manifest."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "web/assets/samples/v1"
CACHE = ROOT / ".cache"
LAYERS = {
    "pp": range(21, 109, 3),
    "mf": range(21, 109),
    "ff": range(21, 109, 3),
}
NOTE_NAMES = ("C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B")


def note_name(midi: int) -> str:
    return f"{NOTE_NAMES[midi % 12]}{midi // 12 - 1}"


def write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp_path = Path(temp.name)
    try:
        temp_path.write_bytes(data)
        temp_path.replace(path)
    finally:
        temp_path.unlink(missing_ok=True)


def scan_samples(directory: Path = SAMPLES) -> list[dict]:
    if not directory.is_dir():
        raise ValueError(f"Sample directory does not exist: {directory}")
    entries = []
    errors = []
    disk_files = sorted(
        path for path in directory.rglob("*")
        if path.is_file() and path.suffix.lower() == ".mp3"
    )
    for layer, midis in LAYERS.items():
        expected = {f"{note_name(midi)}.mp3": midi for midi in midis}
        files = {path.name: path for path in disk_files if path.parent == directory / layer}
        missing = sorted(expected.keys() - files.keys())
        extra = sorted(files.keys() - expected.keys())
        if missing:
            errors.append(f"{layer} missing: {', '.join(missing)}")
        if extra:
            errors.append(f"{layer} unexpected: {', '.join(extra)}")
        for filename, midi in expected.items():
            if filename not in files:
                continue
            size = files[filename].stat().st_size
            if not 0 < size < 25 * 1024 * 1024:
                errors.append(f"{layer}/{filename}: invalid size {size} bytes")
            entries.append({
                "layer": layer,
                "name": note_name(midi),
                "midi": midi,
                "url": f"assets/samples/v1/{layer}/{filename}",
                "bytes": size,
            })
    if len(entries) != len(disk_files):
        errors.append(f"{len(entries)} manifest entries for {len(disk_files)} MP3 files")
    if sum(path.stat().st_size for path in disk_files) >= 10_000_000:
        errors.append("Sample bank must be smaller than 10 MB")
    if errors:
        raise ValueError("\n".join(errors))
    return entries


def main() -> int:
    try:
        entries = scan_samples()
        data = json.dumps(entries, indent=2) + "\n"
        write_atomic(SAMPLES / "manifest.json", data.encode("utf-8"))
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1
    size = sum(entry["bytes"] for entry in entries)
    print(f"Manifest verified: {len(entries)} samples, {size:,} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
