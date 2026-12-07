"""下载 University of Iowa 施坦威（Steinway）88 键实录 MP3 采样到 web/assets/samples/。"""

from __future__ import annotations

import concurrent.futures
import sys
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
SAMPLES_DIR = BASE_DIR / "web" / "assets" / "samples"

# 使用纯降号命名，避免 URL 中出现 '#' 引起代理或浏览器片段解析问题
NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

SOURCE_TEMPLATE = (
    "https://raw.githubusercontent.com/daviddeborin/Piano-Sounds-High-Quality-/master/"
    "All%2088%20Key%20Sounds%20EDITED%20(mp3)/{key_num}.mp3"
)


def key_num_to_note_name(key_num: int) -> str:
    midi = 20 + key_num  # 1 -> MIDI 21 (A0), 88 -> MIDI 108 (C8)
    octave = (midi // 12) - 1
    return f"{NOTE_NAMES_FLAT[midi % 12]}{octave}"


def download_one(key_num: int) -> tuple[int, str, int]:
    note = key_num_to_note_name(key_num)
    target = SAMPLES_DIR / f"{note}.mp3"
    if target.exists() and target.stat().st_size > 20000:
        return (key_num, note, target.stat().st_size)

    url = SOURCE_TEMPLATE.format(key_num=key_num)
    req = urllib.request.Request(url, headers={"User-Agent": "FP30X-Piano-Studio/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = resp.read()
    if len(data) < 10000:
        raise RuntimeError(f"{note} 文件异常偏小 ({len(data)} bytes)")
    target.write_bytes(data)
    return (key_num, note, len(data))


def main() -> int:
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    ok = 0
    total_bytes = 0
    errors: list[str] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futs = {pool.submit(download_one, k): k for k in range(1, 89)}
        for fut in concurrent.futures.as_completed(futs):
            k = futs[fut]
            try:
                _, note, sz = fut.result()
                ok += 1
                total_bytes += sz
            except Exception as exc:
                errors.append(f"key {k}: {exc}")

    print(f"Downloaded {ok}/88 Steinway samples ({total_bytes / (1024 * 1024):.2f} MB) -> {SAMPLES_DIR}")
    if errors:
        print("Errors:", "; ".join(errors[:5]), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
