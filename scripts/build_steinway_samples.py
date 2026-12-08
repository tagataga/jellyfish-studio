"""Build mono MP3s from University of Iowa MIS Steinway B recordings."""

from __future__ import annotations

import concurrent.futures
import math
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from build_sample_manifest import CACHE, LAYERS, SAMPLES, note_name, write_atomic

INDEX_URL = "https://theremin.music.uiowa.edu/MISpiano.html"
SOURCE_CACHE = CACHE / "iowa-mis"
SAMPLE_RATE = 44_100
TARGET_LUFS = {"pp": -29, "mf": -24, "ff": -19}
LOUDNESS_TOLERANCE = 1.0
MAX_ENCODE_ATTEMPTS = 6
MASTER_NAME = re.compile(r"Piano\.(pp|mf|ff)\.([A-G][b#]?\d)\.aiff", re.I)
MASTER_LOCKS = {(layer, midi): Lock() for layer in LAYERS for midi in LAYERS["mf"]}


def ffmpeg_executable() -> str:
    executable = shutil.which(os.environ.get("FFMPEG_PATH") or "ffmpeg")
    if executable:
        return executable
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, RuntimeError) as exc:
        raise ValueError("Install ffmpeg or set FFMPEG_PATH") from exc


def run_ffmpeg(executable: str, *args: str) -> str:
    result = subprocess.run(
        [executable, "-hide_banner", "-nostdin", "-nostats", *args],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90,
    )
    if result.returncode:
        raise ValueError(result.stderr.strip())
    return result.stderr


def integrated_loudness(report: str) -> float:
    readings = re.findall(r"^\s*I:\s*(-?\d+(?:\.\d+)?)\s+LUFS", report, re.M)
    if not readings:
        raise ValueError("FFmpeg did not report integrated loudness")
    return float(readings[-1])


def iowa_url(url: str) -> bool:
    parsed = urllib.parse.urlsplit(url)
    return parsed.scheme == "https" and parsed.hostname == "theremin.music.uiowa.edu"


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "Jellyfish-Studio/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        final_url = response.geturl()
        if not iowa_url(final_url):
            raise ValueError(f"Unexpected Iowa MIS redirect: {final_url}")
        if urllib.parse.urlsplit(final_url).path.lower() == "/oops.html":
            raise FileNotFoundError(url)
        return response.read()


class IowaLinks(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: dict[tuple[str, str], str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        href = dict(attrs).get("href") if tag == "a" else None
        if not href:
            return
        url = urllib.parse.urljoin(INDEX_URL, href)
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme == "http" and parsed.hostname == "theremin.music.uiowa.edu":
            url = parsed._replace(scheme="https").geturl()
        if not iowa_url(url):
            return
        path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
        match = MASTER_NAME.fullmatch(path.rsplit("/", 1)[-1])
        if match:
            url = urllib.parse.quote(url, safe=":/%?=&")
            layer, name = match.groups()
            self.links[layer.lower(), name.lower()] = url


def master_links() -> dict[tuple[str, str], str]:
    index = SOURCE_CACHE / "MISpiano.html"
    data = index.read_bytes() if index.is_file() else fetch(INDEX_URL)
    parser = IowaLinks()
    parser.feed(data.decode("utf-8", errors="replace"))
    for layer in LAYERS:
        if sum(key[0] == layer for key in parser.links) < 80:
            raise ValueError(f"{INDEX_URL}: could not find the official {layer} AIFF inventory")
    if not index.is_file():
        write_atomic(index, data)
    return parser.links


def valid_aiff(data: bytes) -> bool:
    return (
        len(data) >= 12 and data[:4] == b"FORM" and data[8:12] in (b"AIFF", b"AIFC")
        and 12 <= int.from_bytes(data[4:8], "big") + 8 <= len(data)
    )


def get_master(layer: str, midi: int, url: str) -> Path:
    path = SOURCE_CACHE / f"Piano.{layer}.{note_name(midi)}.aiff"
    if path.is_file() and valid_aiff(path.read_bytes()):
        return path
    data = fetch(url)
    if not valid_aiff(data):
        raise ValueError(f"Invalid or incomplete AIFF: {url}")
    write_atomic(path, data)
    return path


def source_note(layer: str, midi: int, links: dict[tuple[str, str], str]) -> tuple[Path, int]:
    # Some keys are missing from Iowa's table or linked to its missing-file page.
    # Keep the layer and tune the nearest available official recording to the target.
    for offset in (0, -1, 1, -2, 2, -3, 3):
        source_midi = midi + offset
        url = links.get((layer, note_name(source_midi).lower()))
        if not url or source_midi not in LAYERS["mf"]:
            continue
        try:
            with MASTER_LOCKS[layer, source_midi]:
                return get_master(layer, source_midi, url), source_midi
        except FileNotFoundError:
            continue
        except urllib.error.HTTPError as exc:
            if exc.code not in (404, 410):
                raise
    raise ValueError("No official same-layer master within three semitones")


def build_one(executable: str, layer: str, midi: int, links: dict[tuple[str, str], str]) -> str:
    master, source_midi = source_note(layer, midi, links)
    name = note_name(midi)
    target = SAMPLES / layer / f"{name}.mp3"
    target.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="steinway-", dir=target.parent) as temp:
        prepared = Path(temp) / "prepared.wav"
        encoded = Path(temp) / target.name
        rate = round(SAMPLE_RATE * 2 ** ((midi - source_midi) / 12))
        # C7 has low-frequency rumble that survives trimming and skews calibration.
        remove_rumble = "highpass=f=750,highpass=f=750," if name == "C7" else ""
        prepare = (
            f"aformat=sample_rates={SAMPLE_RATE}:channel_layouts=mono,"
            f"asetrate={rate},aresample={SAMPLE_RATE},{remove_rumble}"
            "silenceremove=start_periods=1:start_threshold=-67dB:window=0.003,"
            "atrim=duration=6,apad=whole_dur=6"
        )
        run_ffmpeg(executable, "-loglevel", "error", "-i", str(master),
                   "-af", prepare, "-c:a", "pcm_f32le", str(prepared))
        report = run_ffmpeg(executable, "-i", str(prepared), "-af", "ebur128",
                            "-f", "null", "-")
        loudness = integrated_loudness(report)
        if not math.isfinite(loudness) or loudness <= -70:
            raise ValueError(f"Master has no measurable note: {master.name}")
        quiet_c7 = layer == "pp" and name == "C7"
        # The quiet C7 take has an audible transient below its fundamental
        # and residual noise after the note decays.
        attack_filter = "highpass=f=1500,highpass=f=1500," if quiet_c7 else ""
        early_fade = "afade=t=out:st=0.95:d=0.75," if quiet_c7 else ""
        target_loudness = -31 if quiet_c7 else TARGET_LUFS[layer]
        gain = target_loudness - loudness
        # Trimming and limiting can change integrated loudness. Use the decoded
        # MP3 for feedback and apply every correction to the same prepared WAV.
        for _ in range(MAX_ENCODE_ATTEMPTS):
            filters = (
                f"{attack_filter}volume={gain:.2f}dB,alimiter=limit=0.79:attack=3:release=25:level=0:latency=1,"
                "silenceremove=start_periods=1:start_threshold=-56dB:window=0.002,"
                f"apad=whole_dur=6,atrim=duration=6,{early_fade}afade=t=out:st=5.35:d=0.55"
            )
            run_ffmpeg(executable, "-loglevel", "error", "-y", "-i", str(prepared),
                       "-af", filters, "-c:a", "libmp3lame", "-b:a", "80k", str(encoded))
            report = run_ffmpeg(executable, "-i", str(encoded), "-af", "ebur128",
                                "-f", "null", "-")
            loudness = integrated_loudness(report)
            correction = target_loudness - loudness
            if abs(correction) <= LOUDNESS_TOLERANCE:
                encoded.replace(target)
                break
            gain += correction
        else:
            raise ValueError(f"Encoded loudness {loudness:.1f} LUFS did not reach {target_loudness} LUFS")
    if source_midi != midi:
        return f"{layer}/{name}: retuned from official {layer}/{note_name(source_midi)}"
    return ""


def main() -> int:
    try:
        executable = ffmpeg_executable()
        links = master_links()
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {
            pool.submit(build_one, executable, layer, midi, links): f"{layer}/{note_name(midi)}"
            for layer, midis in LAYERS.items() for midi in midis
        }
        for job in concurrent.futures.as_completed(jobs):
            try:
                message = job.result()
                if message:
                    print(message)
            except (OSError, ValueError, subprocess.SubprocessError) as exc:
                errors.append(f"{jobs[job]}: {exc}")
    print(f"Built {len(jobs) - len(errors)}/{len(jobs)} Iowa MIS samples in {SAMPLES}")
    for error in sorted(errors):
        print(error, file=sys.stderr)
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
