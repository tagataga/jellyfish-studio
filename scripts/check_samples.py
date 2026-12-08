"""Measure the published MP3s and optionally render the M1 listening reel."""

from __future__ import annotations

import argparse
import concurrent.futures
import math
import re
import subprocess
import sys
from os.path import abspath
from pathlib import Path
from tempfile import TemporaryDirectory

from build_sample_manifest import LAYERS, ROOT, SAMPLES, scan_samples
from build_steinway_samples import SAMPLE_RATE, ffmpeg_executable, integrated_loudness, run_ffmpeg


def stat(report: str, filter_name: str, field: str) -> float:
    match = re.search(rf"\[astats@{filter_name} [^\]]+\] {field}: (\S+)", report)
    if not match:
        raise ValueError(f"FFmpeg did not report {filter_name}: {field}")
    return float(match[1])


def measure(executable: str, path: Path) -> tuple[float, list[str]]:
    filters = (
        "[0:a]asplit[main][tail];"
        "[main]astats@full=measure_perchannel=none:measure_overall=Peak_level+Number_of_samples,"
        "silencedetect=noise=-60dB:duration=0.010,ebur128[measured];"
        f"[tail]areverse,atrim=end_sample={SAMPLE_RATE // 20},"
        "astats@tail=measure_perchannel=none:measure_overall=Peak_level[ending]"
    )
    report = run_ffmpeg(executable, "-i", str(path), "-filter_complex", filters,
                        "-map", "[measured]", "-map", "[ending]", "-f", "null", "-")
    errors = []
    audio_format = r"Stream #0:\d+.*?Audio: mp3(?: \([^)]+\))?, 44100 Hz, mono\b"
    if not re.search(audio_format, report):
        errors.append("expected mono 44.1 kHz MP3")
    peak = stat(report, "full", "Peak level dB")
    tail_peak = stat(report, "tail", "Peak level dB")
    duration = stat(report, "full", "Number of samples") / SAMPLE_RATE
    if not math.isfinite(peak) or peak > -0.3:
        errors.append(f"peak {peak:.2f} dBFS (expected signal at or below -0.3)")
    if not 0.05 <= duration <= 6.2:
        errors.append(f"duration {duration:.3f}s (expected 0.05–6.2s)")
    if tail_peak > peak - 40:
        errors.append(f"last 50ms are only {peak - tail_peak:.1f} dB below peak")
    starts = re.search(r"silence_start:\s*([-\d.eE+]+)", report)
    if starts and float(starts[1]) <= 1 / SAMPLE_RATE:
        end = re.search(r"silence_end:\s*([-\d.eE+]+)", report[starts.end():])
        if not end or float(end[1]) > 0.010:
            duration_ms = float(end[1]) * 1000 if end else duration * 1000
            errors.append(f"leading silence {duration_ms:.1f} ms (expected at most 10)")
    loudness = integrated_loudness(report)
    if loudness <= -70:
        errors.append("no measurable integrated loudness")
    return loudness, errors


def render_audition(executable: str, target: Path) -> None:
    published = ROOT / "web"
    try:
        published_root = published.resolve()
        destination = target.parent.resolve() / target.name
        resolved_target = target.resolve()
    except RuntimeError as exc:
        raise ValueError(f"Cannot resolve audition output path {target}: {exc}") from exc
    # replace() writes the directory entry, even if it is a symlink.
    if (Path(abspath(target)).is_relative_to(published)
            or destination.is_relative_to(published_root)
            or resolved_target.is_relative_to(published_root)):
        raise ValueError(f"Output path must be outside web/: {target}")

    clips = [
        SAMPLES / layer / f"{note}.mp3"
        for note in ("C1", "C4", "C7") for layer in LAYERS
    ]
    inputs = [arg for clip in clips for arg in ("-i", str(clip))]
    filters = [f"[{i}:a]apad=pad_dur=0.3[clip{i}]" for i in range(len(clips) - 1)]
    streams = "".join(f"[clip{i}]" for i in range(len(clips) - 1)) + f"[{len(clips) - 1}:a]"
    filters.append(f"{streams}concat=n={len(clips)}:v=0:a=1[out]")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as temp:
        wav = Path(temp) / "audition.wav"
        run_ffmpeg(executable, "-loglevel", "error", *inputs,
                   "-filter_complex", ";".join(filters), "-map", "[out]", "-c:a", "pcm_s16le", str(wav))
        wav.replace(destination)
    print(f"Audition WAV: {target}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--audition", type=Path, help="write nine clips in note-then-layer order")
    args = parser.parse_args()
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
            render_audition(executable, args.audition)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            failures.append(f"Audition: {exc}")
    for error in failures:
        print(error, file=sys.stderr)
    print(f"Measured {len(entries)} samples; {len(failures)} failed checks")
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
