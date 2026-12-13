"""Measure the published MP3s and optionally render the M1 listening reel."""

from __future__ import annotations

import argparse
import hashlib
import json
import concurrent.futures
import math
import os
import re
import stat as file_stat
import struct
import subprocess
import sys
import wave
from os.path import abspath, samestat
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import BinaryIO

from build_sample_manifest import LAYERS, ROOT, SAMPLES, scan_samples
from build_steinway_samples import SAMPLE_RATE, ffmpeg_executable, integrated_loudness, run_ffmpeg


RELEASE_SAMPLES = ROOT / "web/assets/samples/v3-iowa-clean"
# Keep the proven response of the approved bank, not an artificial adjacent-note leveling target.
RELEASE_LUFS = {"pp": (-59, -40), "mf": (-44, -18), "ff": (-44, -23)}


def stat(report: str, filter_name: str, field: str) -> float:
    match = re.search(rf"\[astats@{filter_name} [^\]]+\] {field}: (\S+)", report)
    if not match:
        raise ValueError(f"FFmpeg did not report {filter_name}: {field}")
    return float(match[1])


def measure(executable: str, path: Path, *, release_layer: str | None = None) -> tuple[float, list[str]]:
    filters = (
        "[0:a]asplit[main][tail];"
        "[main]astats@full=measure_perchannel=none:measure_overall=Peak_level+Number_of_samples,"
        "silencedetect=noise=-60dB:duration=0.010,ebur128[measured];"
        f"[tail]areverse,atrim=end_sample={SAMPLE_RATE // 20},"
        "astats@tail=measure_perchannel=none:measure_overall=Peak_level[ending]"
    )
    report = run_ffmpeg(executable, "-xerror", "-i", str(path), "-filter_complex", filters,
                        "-map", "[measured]", "-map", "[ending]", "-f", "null", "-")
    errors = []
    channels = "stereo" if release_layer else "mono"
    audio_format = rf"Stream #0:\d+.*?Audio: mp3(?: \([^)]+\))?, 44100 Hz, {channels}\b"
    if not re.search(audio_format, report):
        errors.append(f"expected {channels} 44.1 kHz MP3")
    if release_layer in {"pp", "ff"} and not re.search(audio_format + r"[^\r\n]*128 kb/s\b", report):
        errors.append("expected 128 kb/s for approved pp/ff")
    peak = stat(report, "full", "Peak level dB")
    tail_peak = stat(report, "tail", "Peak level dB")
    duration = stat(report, "full", "Number of samples") / SAMPLE_RATE
    if not math.isfinite(peak) or peak > -0.3:
        errors.append(f"peak {peak:.2f} dBFS (expected signal at or below -0.3)")
    if not 0.05 <= duration <= 6.2:
        errors.append(f"duration {duration:.3f}s (expected 0.05–6.2s)")
    tail_floor = 30 if release_layer else 40
    if tail_peak > peak - tail_floor:
        errors.append(f"last 50ms are only {peak - tail_peak:.1f} dB below peak")
    onset_limit = 0.016 if release_layer == "mf" else 0.010
    starts = re.search(r"silence_start:\s*([-\d.eE+]+)", report)
    if starts and float(starts[1]) <= 1 / SAMPLE_RATE:
        end = re.search(r"silence_end:\s*([-\d.eE+]+)", report[starts.end():])
        if not end or float(end[1]) > onset_limit:
            duration_ms = float(end[1]) * 1000 if end else duration * 1000
            errors.append(f"leading silence {duration_ms:.1f} ms (expected at most {onset_limit * 1000:.0f})")
    loudness = integrated_loudness(report)
    if loudness <= -70:
        errors.append("no measurable integrated loudness")
    if release_layer:
        lo, hi = RELEASE_LUFS[release_layer]
        if not lo <= loudness <= hi:
            errors.append(f"{loudness:.1f} LUFS outside accepted {release_layer} range {lo} to {hi}")
        target_duration = 6.0 if release_layer == "mf" else 4.6
        if abs(duration - target_duration) > 0.02:
            errors.append(f"{duration:.3f}s differs from original {target_duration:.1f}s")
    return loudness, errors


def validate_pcm_wav(existing: BinaryIO, destination: Path, file_size: int) -> None:
    with wave.open(existing) as recording:
        frame_size = recording.getnchannels() * recording.getsampwidth()

    # wave skips some fmt consistency checks and stops at the first data chunk.
    existing.seek(0)
    header = existing.read(12)
    if header[:4] != b"RIFF" or header[8:] != b"WAVE":
        raise ValueError(f"Output is not a readable PCM WAV file: {destination}")
    riff_end = 8 + int.from_bytes(header[4:8], "little")
    while existing.tell() < riff_end:
        chunk = existing.read(8)
        if len(chunk) != 8:
            raise ValueError(f"Output WAV has a truncated RIFF chunk header: {destination}")
        chunk_size = int.from_bytes(chunk[4:], "little")
        chunk_end = existing.tell() + chunk_size + (chunk_size & 1)
        is_data = chunk[:4] == b"data"
        if chunk_end > min(riff_end, file_size):
            detail = "truncated PCM data" if is_data else "a RIFF chunk outside the WAV boundary"
            raise ValueError(f"Output WAV has {detail}: {destination}")
        if chunk[:4] == b"fmt ":
            fmt = existing.read(min(chunk_size, 16))
            if len(fmt) != 16:
                raise ValueError(f"Output WAV has a truncated PCM format: {destination}")
            _, channels, sample_rate, byte_rate, block_align, bits = struct.unpack("<HHIIHH", fmt)
            if sample_rate == 0:
                raise ValueError(f"Output WAV has an invalid PCM sample rate: {destination}")
            expected_align = channels * ((bits + 7) // 8)
            if expected_align == 0 or block_align != expected_align:
                raise ValueError(f"Output WAV has an invalid PCM block alignment: {destination}")
            if byte_rate != sample_rate * block_align:
                raise ValueError(f"Output WAV has an invalid PCM byte rate: {destination}")
        if is_data and chunk_size % frame_size:
            raise ValueError(f"Output WAV has an incomplete PCM frame: {destination}")
        existing.seek(chunk_end)
    if riff_end != file_size:
        raise ValueError(f"Output WAV size does not match its RIFF declaration: {destination}")


def write_audition(wav: Path, destination: Path, overwrite: bool) -> None:
    try:
        # Publish the finished file atomically without replacing an existing entry.
        os.link(wav, destination)
        return
    except FileExistsError as exc:
        if not overwrite:
            raise FileExistsError(f"Output already exists: {destination}; use --overwrite-audition for a WAV file") from exc

    if not file_stat.S_ISREG(destination.lstat().st_mode):
        raise ValueError(f"Output must be a regular WAV file to overwrite: {destination}")
    try:
        with destination.open("rb") as existing:
            validated = os.fstat(existing.fileno())
            validate_pcm_wav(existing, destination, validated.st_size)
    except (EOFError, wave.Error) as exc:
        raise ValueError(f"Output is not a readable PCM WAV file: {destination}") from exc
    current = destination.lstat()
    if not samestat(validated, current) or validated.st_mtime_ns != current.st_mtime_ns:
        raise ValueError(f"Output changed during WAV validation: {destination}")
    wav.replace(destination)


def render_audition(executable: str, target: Path, *, overwrite: bool = False,
                    released: bool = False) -> None:
    if target.suffix.lower() != ".wav":
        raise ValueError(f"Audition output must use the .wav extension: {target}")
    published = ROOT / "web"
    try:
        published_root = published.resolve()
        destination = target.parent.resolve() / target.name
        resolved_target = target.resolve()
    except RuntimeError as exc:
        raise ValueError(f"Cannot resolve audition output path {target}: {exc}") from exc
    # Check both the destination directory entry and any symlink target.
    if (Path(abspath(target)).is_relative_to(published)
            or destination.is_relative_to(published_root)
            or resolved_target.is_relative_to(published_root)):
        raise ValueError(f"Output path must be outside web/: {target}")

    # Repeated handoff runs regenerate this report at a fixed path.
    overwrite = overwrite or destination == ROOT / ".handoff" / "T1" / "audition.wav"
    clips = [
        (RELEASE_SAMPLES if released else SAMPLES) / layer / f"{note}.mp3"
        for note in (("C1", "C4", "Gb7") if released else ("C1", "C4", "C7")) for layer in LAYERS
    ]
    inputs = [arg for clip in clips for arg in ("-i", str(clip))]
    filters = [f"[{i}:a]apad=pad_dur=0.3[clip{i}]" for i in range(len(clips) - 1)]
    streams = "".join(f"[clip{i}]" for i in range(len(clips) - 1)) + f"[{len(clips) - 1}:a]"
    filters.append(f"{streams}concat=n={len(clips)}:v=0:a=1[out]")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as temp:
        wav = Path(temp) / "audition.wav"
        run_ffmpeg(executable, "-loglevel", "error", "-xerror", *inputs,
                   "-filter_complex", ";".join(filters), "-map", "[out]", "-c:a", "pcm_s16le", str(wav))
        write_audition(wav, destination, overwrite)
    print(f"Audition WAV: {target}")


def check_release(args: argparse.Namespace) -> int:
    try:
        bank = json.loads((RELEASE_SAMPLES / "manifest.json").read_text(encoding="utf-8"))
        expected = {"pp": 28, "mf": 88, "ff": 30}
        if len(bank) != 146 or any(sum(row["layer"] == layer for row in bank) != n
                                   for layer, n in expected.items()):
            raise ValueError("Expected 28/88/30 approved samples")
        actual_paths = set(RELEASE_SAMPLES.rglob("*.mp3"))
        declared_paths = {RELEASE_SAMPLES / row["layer"] / (row["name"] + ".mp3") for row in bank}
        if actual_paths != declared_paths or len(declared_paths) != len(bank):
            raise ValueError("Disk/manifest MP3 inventory differs")
        if sum(p.stat().st_size for p in actual_paths) > 13_000_000:
            raise ValueError("Sample bank exceeds 13 MB")
        executable = ffmpeg_executable()
    except (OSError, ValueError, TypeError, KeyError) as exc:
        print(exc, file=sys.stderr)
        return 1

    def inspect(row: dict) -> list[str]:
        path = RELEASE_SAMPLES / row["layer"] / (row["name"] + ".mp3")
        try:
            data = path.read_bytes()
            if len(data) != row["bytes"] or hashlib.sha256(data).hexdigest() != row["sha256"]:
                return ["approved audio SHA-256 or bytes differ"]
            return measure(executable, path, release_layer=row["layer"])[1]
        except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
            return [str(exc)]

    failures = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for row, errors in zip(bank, pool.map(inspect, bank)):
            failures.extend(f"{row['layer']}/{row['name']}: {error}" for error in errors)
    if args.audition and not failures:
        try:
            render_audition(executable, args.audition, overwrite=args.overwrite_audition, released=True)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            failures.append(f"Audition: {exc}")
    for error in failures:
        print(error, file=sys.stderr)
    print(f"Measured {len(bank)} approved Iowa samples; {len(failures)} failed checks")
    return int(bool(failures))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audition", type=Path, help="write nine clips in note-then-layer order to a .wav file")
    parser.add_argument("--overwrite-audition", action="store_true", help="allow replacing an existing PCM WAV file")
    parser.add_argument("--legacy-t1", action="store_true", help="check the historical mono T1 fixture")
    args = parser.parse_args()
    if args.overwrite_audition and args.audition is None:
        parser.error("--overwrite-audition requires --audition")
    if not args.legacy_t1:
        return check_release(args)
    try:
        entries = scan_samples()
        executable = ffmpeg_executable()
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1
    failures = []
    previous = {}
    previous_mf_anchor = None
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [
            pool.submit(measure, executable, SAMPLES / entry["layer"] / f"{entry['name']}.mp3")
            for entry in entries
        ]
        for entry, job in zip(entries, jobs):
            layer = entry["layer"]
            name = entry["name"]
            is_mf_anchor = layer == "mf" and entry["midi"] in LAYERS["pp"]
            try:
                loudness, errors = job.result()
            except (OSError, ValueError, subprocess.SubprocessError) as exc:
                failures.append(f"{layer}/{name}: {exc}")
                previous.pop(layer, None)
                if is_mf_anchor:
                    previous_mf_anchor = None
                continue
            if layer in previous:
                other_name, other_loudness = previous[layer]
                difference = abs(loudness - other_loudness)
                if difference > 3.0 + 1e-9:
                    errors.append(f"loudness differs from {other_name} by {difference:.1f} LU (maximum 3)")
            previous[layer] = name, loudness
            if is_mf_anchor:
                if previous_mf_anchor is not None:
                    other_name, other_loudness = previous_mf_anchor
                    difference = abs(loudness - other_loudness)
                    if difference > 3.0 + 1e-9:
                        errors.append(f"anchor loudness differs from {other_name} by {difference:.1f} LU (maximum 3)")
                previous_mf_anchor = name, loudness
            failures.extend(f"{layer}/{name}: {error}" for error in errors)
    if args.audition:
        try:
            render_audition(executable, args.audition, overwrite=args.overwrite_audition)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            failures.append(f"Audition: {exc}")
    for error in failures:
        print(error, file=sys.stderr)
    print(f"Measured {len(entries)} samples; {len(failures)} failed checks")
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
