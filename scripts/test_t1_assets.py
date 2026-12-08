"""Regression tests for T1 asset verification and offline reuse."""

import contextlib
import hashlib
import io
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import check_samples as samples
import fetch_demo_midis as demos
from build_sample_manifest import note_name


class SampleTests(unittest.TestCase):
    def test_mf_anchor_gap_exceeds_limit_while_semitones_pass(self):
        midis = range(60, 64)
        entries = [{"layer": "mf", "name": note_name(midi), "midi": midi} for midi in midis]
        levels = {note_name(midi): -24 + step * 1.2 for step, midi in enumerate(midis)}
        report = io.StringIO()

        def measure(_executable, path):
            return levels[path.stem], []

        with (
            patch.object(sys, "argv", ["check_samples.py"]),
            patch.object(samples, "scan_samples", return_value=entries),
            patch.object(samples, "ffmpeg_executable"),
            patch.object(samples, "measure", side_effect=measure),
            contextlib.redirect_stdout(io.StringIO()),
            contextlib.redirect_stderr(report),
        ):
            result = samples.main()

        self.assertEqual(result, 1, report.getvalue())
        self.assertRegex(report.getvalue(), r"mf/Eb4: .*C4.*3\.6 LU")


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
