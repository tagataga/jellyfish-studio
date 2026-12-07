"""从 University of Iowa 官方开源库拉取施坦威（Steinway B）pp / ff 双层真实力度母带并转码校准为轻量 MP3。

说明：
- 保留 web/assets/samples/ 下的全 88 键 mf 实录作为主力基座。
- 按小三度（每 3 个半音，覆盖 A0~C8 共 30 个锚点）拉取真实 pp（极弱）与 ff（极强）无损 AIFF 母带。
- 使用本机 ffmpeg 精确裁剪前导静音、限制自然尾韵 4.5s（带平滑淡出）并转码为 128kbps 立体声 MP3，
  存放到 web/assets/samples/pp/ 与 web/assets/samples/ff/，总增量仅 ~3.5 MB，兼顾极致三层力度质感与 iPad 内存安全。
"""

from __future__ import annotations

import concurrent.futures
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
SAMPLES_DIR = BASE_DIR / "web" / "assets" / "samples"


def resolve_ffmpeg() -> str | None:
    env_bin = os.environ.get("FFMPEG_PATH", "").strip()
    if env_bin and Path(env_bin).exists():
        return env_bin
    in_path = shutil.which("ffmpeg")
    if in_path:
        return in_path
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


FFMPEG_EXE = resolve_ffmpeg()

INDEX_URL = "https://theremin.music.uiowa.edu/MISpiano.html"
BASE_URL = "https://theremin.music.uiowa.edu/"

NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

# 小三度全音域锚点（MIDI 21..108，共 30 键：相邻键最大变调仅 ±1 半音，零失真）
ANCHOR_MIDIS = [
    21, 24, 27, 30, 33, 36, 39, 42, 45, 48,
    51, 54, 57, 60, 63, 66, 69, 72, 75, 78,
    81, 84, 87, 90, 93, 96, 99, 102, 105, 108,
]


def midi_to_flat_name(midi: int) -> str:
    octave = (midi // 12) - 1
    return f"{NOTE_NAMES_FLAT[midi % 12]}{octave}"


def fetch_available_links() -> dict[tuple[str, str], str]:
    req = urllib.request.Request(INDEX_URL, headers={"User-Agent": "Jellyfish-Studio/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        html = resp.read().decode("utf-8", errors="ignore")
    links: dict[tuple[str, str], str] = {}
    for m in re.finditer(r'href="([^"]*Piano\.(pp|mf|ff)\.([A-G][b#]?\d)\.aiff)"', html, re.I):
        rel = m.group(1)
        dyn = m.group(2).lower()
        note = m.group(3)
        # 标准化首字母大写
        note = note[0].upper() + note[1:]
        url = urllib.parse.urljoin(BASE_URL, urllib.parse.quote(rel, safe="/:"))
        links[(dyn, note)] = url
    return links


def resolve_anchor(links: dict[tuple[str, str], str], dyn: str, midi: int) -> tuple[str, str] | None:
    # 优先精确命中，若个别极低/极高音官网缺省则取 ±1 半音邻键
    for delta in (0, 1, -1, 2, -2):
        cand_midi = midi + delta
        if 21 <= cand_midi <= 108:
            name = midi_to_flat_name(cand_midi)
            if (dyn, name) in links:
                return (name, links[(dyn, name)])
    return None


def download_and_transcode(dyn: str, note: str, url: str) -> tuple[str, str, int]:
    out_dir = SAMPLES_DIR / dyn
    out_dir.mkdir(parents=True, exist_ok=True)
    out_mp3 = out_dir / f"{note}.mp3"
    if out_mp3.exists() and out_mp3.stat().st_size > 12000:
        return (dyn, note, out_mp3.stat().st_size)

    req = urllib.request.Request(url, headers={"User-Agent": "Jellyfish-Studio/1.0"})
    with urllib.request.urlopen(req, timeout=40) as resp:
        raw = resp.read()

    with tempfile.NamedTemporaryFile(suffix=".aiff", delete=False) as tf:
        tf.write(raw)
        tmp_path = Path(tf.name)

    try:
        # 精准去前导静音（阈值按 pp/ff 区分防切掉 pp 轻柔起音）+ 4.5s 自然尾韵 + 柔和淡出
        thresh = "-54dB" if dyn == "pp" else "-44dB"
        # 温和提升 pp 底噪安全内的可用电平，保持 pp 与 ff 天然动态层次同时防止 Web 端听不见 pp
        gain_filter = "volume=2.2" if dyn == "pp" else "volume=0.85"
        af = (
            f"silenceremove=start_periods=1:start_threshold={thresh}:start_silence=0.006,"
            f"atrim=0:4.6,afade=t=out:st=4.25:d=0.35,{gain_filter}"
        )
        cmd = [
            str(FFMPEG_EXE),
            "-y",
            "-v",
            "error",
            "-i",
            str(tmp_path),
            "-af",
            af,
            "-ar",
            "44100",
            "-ac",
            "2",
            "-b:a",
            "128k",
            str(out_mp3),
        ]
        subprocess.run(cmd, check=True, timeout=30)
        return (dyn, note, out_mp3.stat().st_size)
    finally:
        tmp_path.unlink(missing_ok=True)


def main() -> int:
    if not FFMPEG_EXE or not Path(FFMPEG_EXE).exists():
        print(
            "ffmpeg not found. Please install ffmpeg in PATH or set FFMPEG_PATH.",
            file=sys.stderr,
        )
        return 1

    links = fetch_available_links()
    print(f"Found {len(links)} Iowa Steinway AIFF entries on official page.")

    jobs: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str]] = set()
    for dyn in ("pp", "ff"):
        for midi in ANCHOR_MIDIS:
            resolved = resolve_anchor(links, dyn, midi)
            if resolved and (dyn, resolved[0]) not in seen:
                seen.add((dyn, resolved[0]))
                jobs.append((dyn, resolved[0], resolved[1]))

    print(f"Downloading & transcoding {len(jobs)} Steinway pp/ff master samples...")
    ok = 0
    total_bytes = 0
    errors: list[str] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(download_and_transcode, d, n, u): (d, n) for d, n, u in jobs}
        for fut in concurrent.futures.as_completed(futs):
            d, n = futs[fut]
            try:
                _, _, sz = fut.result()
                ok += 1
                total_bytes += sz
            except Exception as exc:
                errors.append(f"{d}/{n}: {exc}")

    print(
        f"Done: {ok}/{len(jobs)} Steinway pp/ff samples "
        f"({total_bytes / (1024 * 1024):.2f} MB) -> {SAMPLES_DIR}/{{pp,ff}}"
    )
    if errors:
        print("Errors:", "; ".join(errors[:6]), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
