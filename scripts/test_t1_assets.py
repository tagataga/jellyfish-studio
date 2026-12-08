"""Regression tests for T1 asset verification and offline reuse."""

import contextlib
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
        local_name = "ravel_pavane.mid"
        remote_rel = demos.DEMO_MAP[local_name]
        midi = bytes.fromhex("4d546864 00000006 0000 0001 0060 4d54726b 00000004 00ff2f00")
        other_midi = midi[:13] + bytes([0x30]) + midi[14:]
        self.assertTrue(demos.valid_midi(other_midi))

        for published in (None, other_midi):
            with self.subTest(published=published), TemporaryDirectory() as temp:
                target = Path(temp) / local_name
                cache = Path(temp) / "cache"
                if published is not None:
                    target.write_bytes(published)
                with (
                    patch.object(demos, "DEMOS_DIR", target.parent),
                    patch.object(demos, "DEMO_CACHE", cache),
                    patch.object(demos.urllib.request, "urlopen", return_value=io.BytesIO(midi)) as request,
                ):
                    self.assertEqual(demos.download_one(local_name, remote_rel), (local_name, len(midi)))
                request.assert_called_once()
                self.assertEqual(target.read_bytes(), midi)
                self.assertEqual((cache / remote_rel).read_bytes(), midi)


if __name__ == "__main__":
    unittest.main()
