"""Regression tests for T1 asset verification and offline reuse."""

import contextlib
import hashlib
import io
import sys
import unittest
import wave
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import build_steinway_samples as steinway
import check_samples as samples
import fetch_demo_midis as demos
from build_sample_manifest import note_name


class SampleTests(unittest.TestCase):
    def test_c7_pp_keeps_the_attack_quieter_and_suppresses_noise(self):
        executable = samples.ffmpeg_executable()
        with TemporaryDirectory() as temp:
            root = Path(temp)
            master = root / "C7.aiff"
            # Model a short C7 strike with a lower-frequency attack transient
            # and a faint, persistent high-frequency noise floor.
            steinway.run_ffmpeg(
                executable, "-f", "lavfi", "-i",
                r"aevalsrc=0.012*sin(2*PI*2093*t)*exp(-7*max(t-0.3\,0))*gte(t\,0.3)"
                r"+0.01*sin(2*PI*1050*t)*exp(-45*max(t-0.3\,0))*gte(t\,0.3)"
                "+0.00008*sin(2*PI*9000*t):d=6",
                str(master),
            )
            with (
                patch.object(steinway, "SAMPLES", root),
                patch.object(steinway, "source_note", return_value=(master, 96)),
            ):
                for layer in ("pp", "mf"):
                    steinway.build_one(executable, layer, 96, {})

            def rms(layer, start, duration, band="anull"):
                report = steinway.run_ffmpeg(
                    executable, "-ss", start, "-t", duration, "-i", str(root / layer / "C7.mp3"),
                    "-af", band + ",astats@rms=measure_perchannel=none:measure_overall=RMS_level",
                    "-f", "null", "-",
                )
                return samples.stat(report, "rms", "RMS level dB")

            pp_attack = rms("pp", "0", "0.1")
            self.assertLessEqual(pp_attack, rms("mf", "0", "0.1") - 7)
            low_band = "lowpass=f=1350,lowpass=f=1350,lowpass=f=1350"
            self.assertLessEqual(rms("pp", "0", "0.1", low_band), pp_attack - 16)
            self.assertLess(rms("pp", "2", "1"), -75)

    def test_c7_pp_does_not_amplify_low_frequency_rumble(self):
        executable = samples.ffmpeg_executable()
        with TemporaryDirectory() as temp:
            root = Path(temp)
            master = root / "Piano.pp.C7.aiff"
            # Model the steady low-frequency noise and the short, quiet C7 strike.
            steinway.run_ffmpeg(
                executable, "-f", "lavfi", "-i",
                "aevalsrc=0.001*sin(2*PI*35*t)+"
                "0.008*sin(2*PI*2093*t)*exp(-8*max(t-0.3\\,0))*gte(t\\,0.3):d=6",
                str(master),
            )
            with (
                patch.object(steinway, "SAMPLES", root),
                patch.object(steinway, "source_note", return_value=(master, 96)),
            ):
                steinway.build_one(executable, "pp", 96, {})
            report = steinway.run_ffmpeg(
                executable, "-ss", "2", "-t", "1", "-i", str(root / "pp" / "C7.mp3"),
                "-af", "lowpass=f=500,astats@rumble=measure_perchannel=none:measure_overall=RMS_level",
                "-f", "null", "-",
            )
            self.assertLess(samples.stat(report, "rumble", "RMS level dB"), -60)

    def test_corrupt_mp3_fails_measurement_and_audition(self):
        executable = samples.ffmpeg_executable()
        with TemporaryDirectory() as temp:
            root = Path(temp)
            sample_root = root / "samples"
            sample = sample_root / "pp" / "C1.mp3"
            sample.parent.mkdir(parents=True)
            samples.run_ffmpeg(
                executable, "-f", "lavfi", "-i",
                "sine=frequency=440:sample_rate=44100:duration=1",
                "-af", "afade=t=out:st=0.65:d=0.2",
                "-c:a", "libmp3lame", "-b:a", "128k",
                "-id3v2_version", "0", str(sample),
            )
            self.assertEqual(samples.measure(executable, sample)[1], [])
            clean = sample.read_bytes()
            for note in ("C1", "C4", "C7"):
                for layer in samples.LAYERS:
                    clip = sample_root / layer / f"{note}.mp3"
                    clip.parent.mkdir(exist_ok=True)
                    clip.write_bytes(clean)

            # 128 kbps MPEG-1 Layer III at 44.1 kHz uses 417-byte frames plus padding.
            frame = 0
            for _ in range(12):
                self.assertEqual(clean[frame:frame + 2], b"\xff\xfb")
                frame += 417 + ((clean[frame + 2] >> 1) & 1)
            sample.write_bytes(clean[:frame] + b"\0" * 4 + clean[frame + 4:])
            target = root / "audition.wav"
            report = io.StringIO()
            entries = [{"layer": "pp", "name": "C1", "midi": 24}]
            with (
                patch.object(sys, "argv", ["check_samples.py", "--legacy-t1", "--audition", str(target)]),
                patch.object(samples, "SAMPLES", sample_root),
                patch.object(samples, "scan_samples", return_value=entries),
                contextlib.redirect_stdout(io.StringIO()),
                contextlib.redirect_stderr(report),
            ):
                result = samples.main()

            self.assertEqual(result, 1, report.getvalue())
            measurement, separator, audition = report.getvalue().partition("Audition:")
            self.assertIn("pp/C1:", measurement)
            self.assertIn("Header missing", measurement)
            self.assertTrue(separator)
            self.assertIn("Header missing", audition)
            self.assertFalse(target.exists())

    def test_mf_anchor_gap_exceeds_limit_while_semitones_pass(self):
        midis = range(60, 64)
        entries = [{"layer": "mf", "name": note_name(midi), "midi": midi} for midi in midis]
        levels = {note_name(midi): -24 + step * 1.2 for step, midi in enumerate(midis)}
        report = io.StringIO()

        def measure(_executable, path):
            return levels[path.stem], []

        with (
            patch.object(sys, "argv", ["check_samples.py", "--legacy-t1"]),
            patch.object(samples, "scan_samples", return_value=entries),
            patch.object(samples, "ffmpeg_executable"),
            patch.object(samples, "measure", side_effect=measure),
            contextlib.redirect_stdout(io.StringIO()),
            contextlib.redirect_stderr(report),
        ):
            result = samples.main()

        self.assertEqual(result, 1, report.getvalue())
        self.assertRegex(report.getvalue(), r"mf/Eb4: .*C4.*3\.6 LU")

    def test_audition_rejects_non_wav_path_even_if_it_does_not_exist(self):
        with TemporaryDirectory() as temp, patch.object(samples, "run_ffmpeg", side_effect=self.render_wav) as render:
            target = Path(temp) / "settings.toml"
            with self.assertRaisesRegex(ValueError, r"\.wav"):
                samples.render_audition("ffmpeg", target)
            render.assert_not_called()
            self.assertFalse(target.exists())

    def test_audition_does_not_replace_an_existing_file_by_default(self):
        with TemporaryDirectory() as temp, patch.object(samples, "run_ffmpeg", side_effect=self.render_wav):
            target = Path(temp) / "audition.WAV"
            samples.render_audition("ffmpeg", target)
            original = target.read_bytes()
            with self.assertRaisesRegex(FileExistsError, "--overwrite-audition"):
                samples.render_audition("ffmpeg", target)
            self.assertEqual(target.read_bytes(), original)

    def test_audition_preserves_file_created_during_render(self):
        with TemporaryDirectory() as temp:
            target = Path(temp) / "audition.wav"

            def render(*args):
                target.write_bytes(b"created during render")
                self.render_wav(*args)

            with patch.object(samples, "run_ffmpeg", side_effect=render):
                with self.assertRaises(FileExistsError):
                    samples.render_audition("ffmpeg", target)
            self.assertEqual(target.read_bytes(), b"created during render")

    def test_handoff_can_regenerate_its_audition_wav(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            target = root / ".handoff" / "T1" / "audition.wav"
            target.parent.mkdir(parents=True)
            self.render_wav(target)
            report = io.StringIO()

            def render(*args):
                self.render_wav(*args, frames=b"\x01\x00")

            with (
                patch.object(sys, "argv", ["check_samples.py", "--legacy-t1", "--audition", str(target)]),
                patch.object(samples, "ROOT", root),
                patch.object(samples, "scan_samples", return_value=[]),
                patch.object(samples, "ffmpeg_executable"),
                patch.object(samples, "run_ffmpeg", side_effect=render),
                contextlib.redirect_stdout(io.StringIO()),
                contextlib.redirect_stderr(report),
            ):
                self.assertEqual(samples.main(), 0, report.getvalue())
                with wave.open(str(target)) as wav:
                    self.assertEqual(wav.readframes(1), b"\x01\x00")

                target.write_bytes(b"invalid WAV")
                self.assertEqual(samples.main(), 1)
                self.assertIn("not a readable PCM WAV file", report.getvalue())
                self.assertEqual(target.read_bytes(), b"invalid WAV")

                self.render_wav(target, frames=b"\x02\x00\x03\x00")
                truncated = target.read_bytes()[:-1]
                target.write_bytes(truncated)
                self.assertEqual(samples.main(), 1)
                self.assertIn("truncated PCM data", report.getvalue())
                self.assertEqual(target.read_bytes(), truncated)

    def test_audition_cli_overwrites_only_a_valid_wav_with_explicit_flag(self):
        for valid_wav in (False, True):
            with self.subTest(valid_wav=valid_wav), TemporaryDirectory() as temp:
                target = Path(temp) / "audition.wav"
                if valid_wav:
                    self.render_wav(target)
                else:
                    target.write_bytes(b"RIFF\x00\x00\x00\x00WAVE")
                original = target.read_bytes()
                report = io.StringIO()

                def render(*args):
                    self.render_wav(*args, frames=b"\x01\x00")

                with (
                    patch.object(sys, "argv", ["check_samples.py", "--legacy-t1", "--audition", str(target), "--overwrite-audition"]),
                    patch.object(samples, "scan_samples", return_value=[]),
                    patch.object(samples, "ffmpeg_executable"),
                    patch.object(samples, "run_ffmpeg", side_effect=render),
                    contextlib.redirect_stdout(io.StringIO()),
                    contextlib.redirect_stderr(report),
                ):
                    result = samples.main()

                if valid_wav:
                    self.assertEqual(result, 0, report.getvalue())
                    with wave.open(str(target)) as wav:
                        self.assertEqual(wav.readframes(1), b"\x01\x00")
                else:
                    self.assertEqual(result, 1, report.getvalue())
                    self.assertIn("WAV", report.getvalue())
                    self.assertEqual(target.read_bytes(), original)

    def test_handoff_preserves_wav_with_incomplete_pcm_frame(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            target = root / ".handoff" / "T1" / "audition.wav"
            target.parent.mkdir(parents=True)
            self.render_wav(target)
            valid = target.read_bytes()
            for tail, error in ((b"", "truncated PCM data"), (b"\x01\x00", "incomplete PCM frame")):
                with self.subTest(error=error):
                    original = (
                        valid[:4] + b"\x28\0\0\0" + valid[8:40]
                        + b"\x03\0\0\0" + valid[44:] + tail
                    )
                    target.write_bytes(original)
                    report = io.StringIO()
                    with (
                        patch.object(sys, "argv", ["check_samples.py", "--legacy-t1", "--audition", str(target)]),
                        patch.object(samples, "ROOT", root),
                        patch.object(samples, "scan_samples", return_value=[]),
                        patch.object(samples, "ffmpeg_executable"),
                        patch.object(samples, "run_ffmpeg", side_effect=self.render_wav),
                        contextlib.redirect_stdout(io.StringIO()),
                        contextlib.redirect_stderr(report),
                    ):
                        result = samples.main()

                    self.assertEqual(result, 1, report.getvalue())
                    self.assertIn(f"{error}: {target}", report.getvalue())
                    self.assertEqual(target.read_bytes(), original)

    def test_handoff_preserves_wav_with_invalid_pcm_format(self):
        with TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            target = root / ".handoff" / "T1" / "audition.wav"
            target.parent.mkdir(parents=True)
            self.render_wav(target)
            valid = target.read_bytes()
            fmt_start = valid.index(b"fmt ") + 8
            for field, offset, length, value in (
                ("sample rate", 4, 4, 0),
                ("byte rate", 8, 4, 44100),
                ("block alignment", 12, 2, 1),
            ):
                with self.subTest(field=field):
                    start = fmt_start + offset
                    original = valid[:start] + value.to_bytes(length, "little") + valid[start + length:]
                    target.write_bytes(original)
                    report = io.StringIO()
                    with (
                        patch.object(sys, "argv", ["check_samples.py", "--legacy-t1", "--audition", str(target)]),
                        patch.object(samples, "ROOT", root),
                        patch.object(samples, "scan_samples", return_value=[]),
                        patch.object(samples, "ffmpeg_executable"),
                        patch.object(samples, "run_ffmpeg", side_effect=self.render_wav),
                        contextlib.redirect_stdout(io.StringIO()),
                        contextlib.redirect_stderr(report),
                    ):
                        result = samples.main()

                    self.assertEqual((result, target.read_bytes()), (1, original))
                    self.assertIn(f"{field}: {target}", report.getvalue())

    @staticmethod
    def render_wav(*args, frames=b"\x00\x00"):
        with wave.open(str(args[-1]), "wb") as wav:
            wav.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
            wav.writeframes(frames)


class DemoTests(unittest.TestCase):
    local_name = "ravel_pavane.mid"
    remote_rel = demos.DEMO_MAP[local_name]
    midi = bytes.fromhex("4d546864 00000006 0000 0001 0060 4d54726b 00000004 00ff2f00")
    other_midi = midi[:13] + bytes([0x30]) + midi[14:]
    blob_id = hashlib.sha1(
        f"blob {len(midi)}\0".encode("ascii") + midi, usedforsecurity=False
    ).hexdigest()

    def test_all_published_demos_are_reused_with_an_empty_cache(self):
        summary = io.StringIO()
        report = io.StringIO()
        with (
            TemporaryDirectory() as temp,
            patch.object(demos, "DEMO_CACHE", Path(temp)),
            patch.object(demos.urllib.request, "urlopen", side_effect=AssertionError("network requested")),
            patch.object(demos, "write_atomic", side_effect=AssertionError("asset write attempted")),
            contextlib.redirect_stdout(summary),
            contextlib.redirect_stderr(report),
        ):
            result = demos.main()

        self.assertEqual(result, 0, report.getvalue())
        self.assertIn("Available: 13/13", summary.getvalue())

    def test_missing_or_mismatched_demo_is_downloaded(self):
        local_name, remote_rel = self.local_name, self.remote_rel
        midi, other_midi = self.midi, self.other_midi
        self.assertTrue(demos.valid_midi(other_midi))

        for published, cached in ((None, None), (other_midi, None), (None, other_midi)):
            with self.subTest(published=published, cached=cached), TemporaryDirectory() as temp:
                target = Path(temp) / local_name
                cache = Path(temp) / "cache"
                if published is not None:
                    target.write_bytes(published)
                if cached is not None:
                    (cache / remote_rel).parent.mkdir(parents=True)
                    (cache / remote_rel).write_bytes(cached)
                with (
                    patch.object(demos, "DEMOS_DIR", target.parent),
                    patch.object(demos, "DEMO_CACHE", cache),
                    patch.dict(demos.PUBLISHED_BLOBS, {local_name: self.blob_id}),
                    patch.object(demos.urllib.request, "urlopen", return_value=io.BytesIO(midi)) as request,
                ):
                    self.assertEqual(demos.download_one(local_name, remote_rel), (local_name, len(midi)))
                request.assert_called_once()
                self.assertRegex(request.call_args.args[0].full_url, r"/asap-dataset/[0-9a-f]{40}/")
                self.assertEqual(target.read_bytes(), midi)
                self.assertEqual((cache / remote_rel).read_bytes(), midi)

    def test_mismatched_cache_preserves_verified_published_demo(self):
        self.assertTrue(demos.valid_midi(self.other_midi))
        with TemporaryDirectory() as temp:
            target = Path(temp) / self.local_name
            cache = Path(temp) / "cache"
            cached = cache / self.remote_rel
            target.write_bytes(self.midi)
            cached.parent.mkdir(parents=True)
            cached.write_bytes(self.other_midi)
            with (
                patch.object(demos, "DEMOS_DIR", target.parent),
                patch.object(demos, "DEMO_CACHE", cache),
                patch.dict(demos.PUBLISHED_BLOBS, {self.local_name: self.blob_id}),
                patch.object(demos.urllib.request, "urlopen", side_effect=AssertionError("network requested")),
                patch.object(demos, "write_atomic", wraps=demos.write_atomic) as write,
            ):
                self.assertEqual(
                    demos.download_one(self.local_name, self.remote_rel), (self.local_name, len(self.midi))
                )
            self.assertEqual(target.read_bytes(), self.midi)
            write.assert_not_called()

    def test_mismatched_download_is_rejected_before_writing(self):
        self.assertTrue(demos.valid_midi(self.other_midi))
        for published in (None, self.other_midi):
            with self.subTest(published=published), TemporaryDirectory() as temp:
                target = Path(temp) / self.local_name
                cache = Path(temp) / "cache"
                if published is not None:
                    target.write_bytes(published)
                with (
                    patch.object(demos, "DEMOS_DIR", target.parent),
                    patch.object(demos, "DEMO_CACHE", cache),
                    patch.dict(demos.PUBLISHED_BLOBS, {self.local_name: self.blob_id}),
                    patch.object(demos.urllib.request, "urlopen", return_value=io.BytesIO(self.other_midi)),
                ):
                    with self.assertRaisesRegex(ValueError, "摘要不匹配"):
                        demos.download_one(self.local_name, self.remote_rel)
                self.assertEqual(target.read_bytes() if target.exists() else None, published)
                self.assertFalse((cache / self.remote_rel).exists())


if __name__ == "__main__":
    unittest.main()
