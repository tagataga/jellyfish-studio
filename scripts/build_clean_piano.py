"""Rebuild the soft layer from Iowa stereo AIFFs cached in .cache/iowa-mis.

Run with Python 3.12, numpy, scipy, soundfile and ffmpeg (libmp3lame).
The pinned Git tree supplies the reference manifest and unmodified mf/ff.
"""
from hashlib import sha256
from io import BytesIO
import json
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import ndimage, signal

from build_sample_manifest import CACHE, ROOT, write_atomic

REFERENCE = "378651f19cf9657c8a5b8abf1923a546d756550c"
OLD = "assets/samples/v2-iowa-8086"
NEW = "assets/samples/v3-iowa-clean"
RATE = 44100
LENGTH = round(4.6 * RATE)


def db(x):
    return 10 * np.log10(np.mean(x ** 2) + 1e-20)


def clean_soft(row, reference, dest):
    source = row["source"]
    master = CACHE / "iowa-mis" / source["file"]
    if sha256(master.read_bytes()).hexdigest() != source["sha256"]:
        raise ValueError(f"AIFF checksum mismatch: {master}")
    raw, rate = sf.read(master, frames=6 * RATE)
    if rate != RATE or raw.shape[1] != 2:
        raise ValueError(f"Expected stereo 44.1 kHz: {master}")
    f0 = 440 * 2 ** ((row["midi"] - 69) / 12)
    # Remove DC and sub-fundamental room rumble without shifting stereo phase.
    hp = signal.butter(6, max(21, 0.68 * f0), "highpass", fs=RATE, output="sos")
    raw = signal.sosfiltfilt(hp, raw, axis=0)
    # Locate the hammer in the lossless source, including the very short upper notes.
    energy = np.mean(raw[:44000].reshape(-1, 44, 2) ** 2, axis=(1, 2))
    threshold = max(energy.max() * 0.006, np.median(energy[:30]) * 10)
    # A1 has a soft mechanical bump about 50 ms before the hammer strike.
    if row["midi"] == 33:
        threshold = energy.max() * 0.04
    onset = int(np.flatnonzero(energy > threshold)[0]) * 44
    start = onset - round(0.003 * RATE)
    if start < 0 or start + LENGTH > len(raw):
        raise ValueError(f"Unexpected attack position: {master}")

    # Estimate each bin's background from the pre-strike room or, on high notes,
    # the quiet portion after the strings have died away. Link both channels.
    size = 8192 if f0 < 100 else 4096
    options = dict(fs=RATE, nperseg=size, noverlap=size * 7 // 8)
    hz, time, z = signal.stft(raw.T, **options)
    power = np.mean(abs(z) ** 2, axis=0)
    quiet = time < (start - size // 2) / RATE if f0 < 900 else time > 5
    floor = np.median(power[:, quiet], axis=1, keepdims=True)
    floor = ndimage.gaussian_filter1d(floor, 0.8, axis=0) + 1e-20
    smooth = ndimage.gaussian_filter(power, (0.8, 1.5))
    # Keep strong strings, reduce stationary noise and soften the transition
    # through the noise floor. Leave extra transient detail during the hammer.
    snr = smooth / floor
    attack = np.exp(-np.maximum(time - onset / RATE, 0) / 0.045)
    mask = snr / (snr + 20 - 16 * attack)
    mask = ndimage.gaussian_filter(mask, (0.7, 1.2))
    # At the very top, the recorded room is almost as loud as the string.
    # Follow the actual stretched fundamental, including its sidebands.
    if row["midi"] >= 102:
        near = (hz > 0.96 * f0) & (hz < 1.07 * f0)
        early = (time > start / RATE) & (time < start / RATE + 0.15)
        peak = hz[near][power[near][:, early].mean(axis=1).argmax()]
        distance = np.abs(hz[:, None] - peak)
        mask *= 0.008 + 0.992 / (1 + (distance / 85) ** 6)
    _, clean = signal.istft(z * mask, **options)
    pcm = clean.T[start:start + LENGTH].copy()

    # Match the established register balance using only energy above rumble.
    # Restore the faint top octave while retaining 6 dB of peak headroom.
    old, _ = sf.read(BytesIO(reference))
    old = signal.sosfiltfilt(hp, old, axis=0)
    n = round(0.3 * RATE)
    target = max(db(old[:n]), -49 - max(0, row["midi"] - 90) * 0.35)
    gain = min(target - db(pcm[:n]), -6 - 20 * np.log10(np.max(abs(pcm))))
    pcm *= 10 ** (gain / 20)
    pcm[:88] *= np.sin(np.linspace(0, np.pi / 2, 88))[:, None] ** 2
    fade = round(0.55 * RATE)
    pcm[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2

    with TemporaryDirectory() as tmp:
        output = Path(tmp) / "note.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "2",
                        "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "128k", str(output)],
                       input=pcm.astype("<f4").tobytes(), check=True)
        result = output.read_bytes()
    write_atomic(dest, result)
    source.pop("audioFrames")
    source.update(method="iowa-aiff-spectral-v3", startFrame=start, encodingGainDb=round(float(gain), 4))
    row.update(bytes=len(result), sha256=sha256(result).hexdigest())
    print(f"{row['name']}: gain {gain:.1f} dB, first 300ms {db(pcm[:n]):.1f}, tail {db(pcm[3*RATE:4*RATE]):.1f}")


def main():
    archive = subprocess.check_output(["git", "archive", "--format=tar", REFERENCE, f"web/{OLD}"], cwd=ROOT)
    with tarfile.open(fileobj=BytesIO(archive)) as bank:
        rows = json.load(bank.extractfile(f"web/{OLD}/manifest.json"))
        for row in rows:
            data = bank.extractfile(f"web/{row['url']}").read()
            if sha256(data).hexdigest() != row["sha256"]:
                raise ValueError(row["url"])
            row["url"] = row["url"].replace(OLD, NEW)
            dest = ROOT / "web" / row["url"]
            if row["layer"] == "pp":
                clean_soft(row, data, dest)
            else:
                write_atomic(dest, data)
    write_atomic(ROOT / "web" / NEW / "manifest.json", (json.dumps(rows, indent=2) + "\n").encode())


if __name__ == "__main__":
    main()
