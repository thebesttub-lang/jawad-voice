"""Stdlib-only unit tests for JAWAD VOICE STUDIO desktop persistence & subtitles."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from jawad_studio.core.library_db import StudioLibraryDB
from jawad_studio.core.speech_engine import OfflineSpeechEngine, TranscriptSegment


class TestDesktopCore(unittest.TestCase):
    def test_library_db_crud_settings_logs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = StudioLibraryDB(Path(tmp) / "library.sqlite3")
            rec = {
                "id": "rec-1",
                "title": "تجربة صوتية",
                "created_at": "2026-12-27T12:00:00+00:00",
                "duration_sec": 12.5,
                "sample_rate": 48000,
                "bit_depth": 24,
                "size_bytes": 1800000,
                "microphone_name": "Studio Mic",
                "original_path": "/tmp/orig.wav",
            }
            db.upsert_recording(rec)
            rows = db.list_recordings()
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["title"], "تجربة صوتية")

            db.rename_recording("rec-1", "حلقة بودكاست 1")
            got = db.get_recording("rec-1")
            self.assertIsNotNone(got)
            self.assertEqual(got["title"], "حلقة بودكاست 1")

            db.set_setting("default_format", "wav24")
            self.assertEqual(db.get_setting("default_format"), "wav24")
            self.assertEqual(db.get_setting("missing_key", "fallback"), "fallback")

            db.add_log("info", "dsp", "تمت المعالجة")
            self.assertEqual(len(db.list_logs()), 1)
            db.clear_logs()
            self.assertEqual(len(db.list_logs()), 0)

            db.delete_recording("rec-1")
            self.assertEqual(db.list_recordings(), [])

    def test_export_srt_and_vtt(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            segs = [
                TranscriptSegment(0.5, 3.25, "مرحباً بكم في الاستوديو"),
                TranscriptSegment(4.0, 7.5, "تسجيل محلي بالكامل"),
            ]
            srt = Path(tmp) / "out.srt"
            vtt = Path(tmp) / "out.vtt"
            OfflineSpeechEngine.export_srt(segs, srt)
            OfflineSpeechEngine.export_vtt(segs, vtt)
            self.assertIn("00:00:00,500 --> 00:00:03,250", srt.read_text(encoding="utf-8"))
            vtt_txt = vtt.read_text(encoding="utf-8")
            self.assertTrue(vtt_txt.startswith("WEBVTT"))
            self.assertIn("00:00:04.000 --> 00:00:07.500", vtt_txt)


if __name__ == "__main__":
    unittest.main()
