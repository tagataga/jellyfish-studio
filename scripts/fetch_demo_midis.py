"""从开源 ASAP Dataset（CC BY-NC-SA 4.0）一键下载 37 首真人钢琴家实录标准 MIDI 示范曲。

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
    "ravel_barque.mid": "Ravel/Miroirs/3_Une_Barque/DupreeF20.mid",
    "ravel_alborada.mid": "Ravel/Miroirs/4_Alborada_del_gracioso/CHOE02.mid",
    "debussy_pour_le_piano_1.mid": "Debussy/Pour_le_Piano/1/MunA12M.mid",
    "chopin_ballade_4.mid": "Chopin/Ballades/4/ChenC04M.mid",
    "chopin_berceuse.mid": "Chopin/Berceuse_op_57/LeungM07M.mid",
    "chopin_op10_3.mid": "Chopin/Etudes_op_10/3/SunMeiting08.mid",
    "schubert_op90_4.mid": "Schubert/Impromptu_op.90_D.899/4/Dossin04.mid",
    "schumann_arabeske.mid": "Schumann/Arabeske/Min09M.mid",
    "brahms_op118_2.mid": "Brahms/Six_Pieces_op_118/2/Shilyaev03.mid",
    "chopin_op25_11.mid": "Chopin/Etudes_op_25/11/ChenS02.mid",
    "chopin_polonaise_53.mid": "Chopin/Polonaises/53/Chon08M.mid",
    "liszt_gondoliera.mid": "Liszt/Annees_de_pelerinage_2/1_Gondoliera/LeungM08M.mid",
    "liszt_s145_2.mid": "Liszt/Concert_Etude_S145/2/Lo02.mid",
    "liszt_mephisto.mid": "Liszt/Mephisto_Waltz/Avdeeva03.mid",
    "rach_op23_6.mid": "Rachmaninoff/Preludes_op_23/6/Nikiforov14M.mid",
    "rach_op32_5.mid": "Rachmaninoff/Preludes_op_32/5/KorchinskayaKogan03.mid",
    "scriabin_op8_11.mid": "Scriabin/Etudes_op_8/11/Shi03.mid",
    "glinka_lark.mid": "Glinka/The_Lark/Denisova10M.mid",
    "beethoven_op13_3.mid": "Beethoven/Piano_Sonatas/8-3/Na06M.mid",
    "beethoven_op31_2_3.mid": "Beethoven/Piano_Sonatas/17-3/KaszoS11M.mid",
    "mozart_k475.mid": "Mozart/Fantasie_475/Huangci05M.mid",
    "haydn_hob49_1.mid": "Haydn/Keyboard_Sonatas/49-1/Hou01.mid",
    "bach_bwv846_fugue.mid": "Bach/Fugue/bwv_846/Shi05M.mid",
    "bach_italian.mid": "Bach/Italian_concerto/KyykhynenT03.mid",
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
    "ravel_barque.mid": "a08c26fa3f39588c7afd8a0ad1492ca88caca020",
    "ravel_alborada.mid": "9c5ccb3c872475c798a3c7a4d02e55b73575cd55",
    "debussy_pour_le_piano_1.mid": "53fb5062b2905d4dc9d34d7c45c150823ceb6aa2",
    "chopin_ballade_4.mid": "0c97b24d5aa1f7c7313bf134ed226c34ae5a2f27",
    "chopin_berceuse.mid": "22c93a0f60c0a45a374dcbf8480443d5d9233027",
    "chopin_op10_3.mid": "e964fd3750cb7e7b1dbd82ee5f2fe0fee93913fb",
    "schubert_op90_4.mid": "47b7785c61bee8f1cea5755a6bf73c54114734d7",
    "schumann_arabeske.mid": "9e9f46e2c34cebe581c2e8b0d1b3d0d75e8e5a04",
    "brahms_op118_2.mid": "28b16d8bc22893d677c7eb3d37178a725814e585",
    "chopin_op25_11.mid": "48f14e431fcf9d8927c15d97d472c5a946e27b40",
    "chopin_polonaise_53.mid": "63fb49e3454537080ac00f7d57ab5b21cc662113",
    "liszt_gondoliera.mid": "7a5ed6e6f952b3a1fd93041c922ed31d295594aa",
    "liszt_s145_2.mid": "d92d77e03730dfebaf2922f330be45e62a2c8309",
    "liszt_mephisto.mid": "ae7e0b4e43c29deffbed2dc490f5da8f80a2f2b7",
    "rach_op23_6.mid": "1dd0d3c5dc9c6d1cb4472a3c29dbc5b3841f1b50",
    "rach_op32_5.mid": "2338c0268e09867e2eb5e01b7766d21b1881a690",
    "scriabin_op8_11.mid": "b1d7874227c5a808d18f0cd13c90397b62377e6b",
    "glinka_lark.mid": "0f7d0deb737b6e2aad95362b1b771fc7443001e9",
    "beethoven_op13_3.mid": "5bfef0bd80479332c5a91683b17b9dd51009a523",
    "beethoven_op31_2_3.mid": "27c7040d0e4bda8e8153ba247764afbc0e999e17",
    "mozart_k475.mid": "a4e9fab3ec629f72ed1a6e297f83b072054c35b6",
    "haydn_hob49_1.mid": "2742572e95f4176dd21deee440e9df1f5c8e665b",
    "bach_bwv846_fugue.mid": "19fb2e9964b179bb5a1c8e6bd1b8fc3875d27060",
    "bach_italian.mid": "64d4d18871e835081901a86044dce91166fdc2f1",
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
