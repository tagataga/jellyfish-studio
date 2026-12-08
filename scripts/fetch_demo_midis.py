"""从开源 ASAP Dataset（CC BY-NC-SA 4.0）一键下载 13 首真人钢琴家实录标准 MIDI 示范曲。

来源致谢：
- fosfrancesco/asap-dataset (Aligned Scores and Performances, International Piano-e-Competition)
- 仅供个人欣赏、练琴学习与非商业研究用途。
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import sys
import urllib.request

from build_sample_manifest import CACHE, ROOT, write_atomic

DEMOS_DIR = ROOT / "web" / "assets" / "demos"
DEMO_CACHE = CACHE / "asap"
ASAP_REVISION = "afc815c75c42e83a79c03feb6da8a35e77d4c6b8"  # v1.2
RAW_BASE = f"https://raw.githubusercontent.com/fosfrancesco/asap-dataset/{ASAP_REVISION}/"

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

# Git blob SHA-1 IDs of the published ASAP copies, including the blob header.
PUBLISHED_BLOBS = {
    "ravel_pavane.mid": "1a2ae747d86b12c4bbc365b7e0f2d389f5b222c9",
    "ravel_ondine.mid": "eb2a0465bda6727c62576070f95cd862f3404375",
    "debussy_reflets.mid": "26e87c69da5a3ffac8cb3b549ac10d3ee553ddc5",
    "chopin_ballade_1.mid": "05edb7888e70d5f9e0f3b61bdf079e8d92601b88",
    "chopin_barcarolle.mid": "82b23c0aa979304468cb1223a9d3998c16af5147",
    "chopin_op10_12.mid": "0a927b077c1cf4ef5c4aa4c0d7fdd2a8a1111caf",
    "liszt_campanella.mid": "eea9397aaca43189f1960e95c2deb6b8eba12807",
    "rach_op23_4.mid": "3d6af449b52bd830688e17fcbab92c882ef04111",
    "beethoven_op13_2.mid": "5fb56450212cb002acf80f74bfada3ab30edadc6",
    "beethoven_op27_3.mid": "f200cd5eaafac579f3186a76d72907d9b63b96a1",
    "schubert_op90_3.mid": "0454eadf8d226518bf2aad2d2b40c26dfbd62c72",
    "mozart_k331_3.mid": "166d538701d4d7d71e81fdff0e16e181ab4fb14e",
    "bach_bwv846.mid": "b44574a62d503c7bf3af20f0f1a103273f8a844e",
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


def blob_id(data: bytes) -> str:
    header = f"blob {len(data)}\0".encode("ascii")
    return hashlib.sha1(header + data, usedforsecurity=False).hexdigest()


def download_one(local_name: str, remote_rel: str) -> tuple[str, int]:
    expected = PUBLISHED_BLOBS[local_name]
    target = DEMOS_DIR / local_name
    if target.is_file():
        published = target.read_bytes()
        if blob_id(published) == expected:
            return local_name, len(published)

    cached = DEMO_CACHE / remote_rel
    data = cached.read_bytes() if cached.is_file() else b""
    if blob_id(data) != expected:
        req = urllib.request.Request(RAW_BASE + remote_rel, headers={"User-Agent": "Jellyfish-Studio/1.0"})
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
        if not valid_midi(data):
            raise ValueError(f"{remote_rel} 不是完整的标准 MIDI 文件")
        actual = blob_id(data)
        if actual != expected:
            raise ValueError(f"{remote_rel} 摘要不匹配（预期 {expected}，实际 {actual}）")
        write_atomic(cached, data)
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
