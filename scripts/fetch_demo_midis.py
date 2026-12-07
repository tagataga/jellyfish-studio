"""从开源 ASAP Dataset（CC BY-NC-SA 4.0）一键下载 13 首真人钢琴家实录标准 MIDI 示范曲。

来源致谢：
- fosfrancesco/asap-dataset (Aligned Scores and Performances, International Piano-e-Competition)
- 仅供个人欣赏、练琴学习与非商业研究用途。
"""

from __future__ import annotations

import concurrent.futures
import sys
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DEMOS_DIR = BASE_DIR / "web" / "assets" / "demos"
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


def download_one(local_name: str, remote_rel: str) -> tuple[str, int]:
    target = DEMOS_DIR / local_name
    if target.exists() and target.stat().st_size > 2000:
        return (local_name, target.stat().st_size)
    req = urllib.request.Request(RAW_BASE + remote_rel, headers={"User-Agent": "Jellyfish-Studio/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = resp.read()
    if not data.startswith(b"MThd"):
        raise RuntimeError(f"{local_name} 不是有效的标准 MIDI 文件")
    target.write_bytes(data)
    return (local_name, len(data))


def main() -> int:
    DEMOS_DIR.mkdir(parents=True, exist_ok=True)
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

    print(f"Downloaded {ok}/{len(DEMO_MAP)} authentic demo MIDIs ({total_bytes / 1024:.1f} KB) -> {DEMOS_DIR}")
    if errors:
        print("Errors:", "; ".join(errors[:5]), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
