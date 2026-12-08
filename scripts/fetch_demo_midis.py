"""从开源 ASAP Dataset（CC BY-NC-SA 4.0）一键下载 13 首真人钢琴家实录标准 MIDI 示范曲。

来源致谢：
- fosfrancesco/asap-dataset (Aligned Scores and Performances, International Piano-e-Competition)
- 仅供个人欣赏、练琴学习与非商业研究用途。
"""

from __future__ import annotations

import concurrent.futures
import sys
import urllib.request

from build_sample_manifest import CACHE, ROOT, write_atomic

DEMOS_DIR = ROOT / "web" / "assets" / "demos"
DEMO_CACHE = CACHE / "asap"
RAW_BASE = "https://raw.githubusercontent.com/fosfrancesco/asap-dataset/master/"

DEMO_MAP: dict[str, str] = {
    "ravel_pavane.mid": "Ravel/Pavane/ChenS03.mid",
    "ravel_ondine.mid": "Ravel/Gaspard_de_la_Nuit/1_Ondine/Albright01.mid",
    "debussy_reflets.mid": "Debussy/Images_Book_1/1_Reflets_dans_lEau/Kleisen11M.mid",
    "chopin_ballade_1.mid": "Chopin/Ballades/1/Ali01.mid",
    "chopin_barcarolle.mid": "Chopin/Barcarolle/Kociuban13.mid",
    "chopin_op10_12.mid": "Chopin/Etudes_op_10/12/Bult-ItoS04M.mid",
    "liszt_campanella.mid": "Liszt/Gran_Etudes_de_Paganini/2_La_campanella/Albright04.mid",
    "rach_op23_4.mid": "Rachmaninoff/Preludes_op_23/4/ChenGuang12M.mid",
    "beethoven_op13_2.mid": "Beethoven/Piano_Sonatas/8-2/Na06.mid",
    "beethoven_op27_3.mid": "Beethoven/Piano_Sonatas/14-3/Meek03.mid",
    "schubert_op90_3.mid": "Schubert/Impromptu_op.90_D.899/3/Hou06M.mid",
    "mozart_k331_3.mid": "Mozart/Piano_Sonatas/11-3/Stahievitch02.mid",
    "bach_bwv846.mid": "Bach/Prelude/bwv_846/Shi05M.mid",
}


def valid_midi(data: bytes) -> bool:
    if len(data) < 14 or not data.startswith(b"MThd\x00\x00\x00\x06"):
        return False
    offset = 14
    tracks = int.from_bytes(data[10:12], "big")
    for _ in range(tracks):
        if offset + 8 > len(data) or data[offset:offset + 4] != b"MTrk":
            return False
        offset += 8 + int.from_bytes(data[offset + 4:offset + 8], "big")
    return tracks > 0 and offset == len(data)


def download_one(local_name: str, remote_rel: str) -> tuple[str, int]:
    cached = DEMO_CACHE / remote_rel
    data = cached.read_bytes() if cached.is_file() else b""
    if not valid_midi(data):
        req = urllib.request.Request(RAW_BASE + remote_rel, headers={"User-Agent": "Jellyfish-Studio/1.0"})
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
        if not valid_midi(data):
            raise ValueError(f"{remote_rel} 不是完整的标准 MIDI 文件")
        write_atomic(cached, data)
    target = DEMOS_DIR / local_name
    if not target.is_file() or target.read_bytes() != data:
        write_atomic(target, data)
    return local_name, len(data)


def main() -> int:
    ok = 0
    total_bytes = 0
    errors: list[str] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(download_one, k, v): k for k, v in DEMO_MAP.items()}
        for fut in concurrent.futures.as_completed(futs):
            k = futs[fut]
            try:
                _, sz = fut.result()
                ok += 1
                total_bytes += sz
            except Exception as exc:
                errors.append(f"{k}: {exc}")

    print(f"Available: {ok}/{len(DEMO_MAP)} demo MIDIs ({total_bytes / 1024:.1f} KB) -> {DEMOS_DIR}")
    for error in sorted(errors):
        print(error, file=sys.stderr)
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
