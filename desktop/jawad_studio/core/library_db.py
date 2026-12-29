"""Crash-safe SQLite WAL-mode local library database."""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional


class StudioLibraryDB:
    """Stores recording metadata, presets, transcripts, and settings locally."""

    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS recordings (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    duration_sec REAL NOT NULL,
                    sample_rate INTEGER NOT NULL,
                    bit_depth INTEGER NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    microphone_name TEXT,
                    original_path TEXT NOT NULL,
                    cleaned_path TEXT,
                    processed_path TEXT,
                    processing_status TEXT NOT NULL DEFAULT 'original_only',
                    transcription_status TEXT NOT NULL DEFAULT 'none',
                    detected_language TEXT,
                    transcript_json TEXT
                );
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    level TEXT NOT NULL,
                    module TEXT NOT NULL,
                    message TEXT NOT NULL
                );
                """
            )

    def upsert_recording(self, rec: Dict[str, Any]) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO recordings (
                    id, title, created_at, duration_sec, sample_rate, bit_depth,
                    size_bytes, microphone_name, original_path, cleaned_path,
                    processed_path, processing_status, transcription_status,
                    detected_language, transcript_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    title=excluded.title,
                    cleaned_path=excluded.cleaned_path,
                    processed_path=excluded.processed_path,
                    processing_status=excluded.processing_status,
                    transcription_status=excluded.transcription_status,
                    detected_language=excluded.detected_language,
                    transcript_json=excluded.transcript_json;
                """,
                (
                    rec["id"],
                    rec["title"],
                    rec["created_at"],
                    float(rec["duration_sec"]),
                    int(rec["sample_rate"]),
                    int(rec["bit_depth"]),
                    int(rec["size_bytes"]),
                    rec.get("microphone_name", ""),
                    rec["original_path"],
                    rec.get("cleaned_path"),
                    rec.get("processed_path"),
                    rec.get("processing_status", "original_only"),
                    rec.get("transcription_status", "none"),
                    rec.get("detected_language"),
                    json.dumps(rec.get("transcript", []), ensure_ascii=False),
                ),
            )

    def list_recordings(self) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM recordings ORDER BY created_at DESC;").fetchall()
            result = []
            for row in rows:
                d = dict(row)
                d["transcript"] = json.loads(d.pop("transcript_json") or "[]")
                result.append(d)
            return result

    def get_recording(self, rec_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM recordings WHERE id = ?;", (rec_id,)).fetchone()
            if row is None:
                return None
            d = dict(row)
            d["transcript"] = json.loads(d.pop("transcript_json") or "[]")
            return d

    def rename_recording(self, rec_id: str, new_title: str) -> None:
        cleaned = new_title.strip()
        if not cleaned:
            raise ValueError("Recording title cannot be empty.")
        with self._connect() as conn:
            conn.execute("UPDATE recordings SET title = ? WHERE id = ?;", (cleaned, rec_id))

    def delete_recording(self, rec_id: str) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM recordings WHERE id = ?;", (rec_id,))

    def get_setting(self, key: str, default: Any = None) -> Any:
        with self._connect() as conn:
            row = conn.execute("SELECT value_json FROM settings WHERE key = ?;", (key,)).fetchone()
            if row is None:
                return default
            return json.loads(row["value_json"])

    def set_setting(self, key: str, value: Any) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO settings (key, value_json) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json;
                """,
                (key, json.dumps(value, ensure_ascii=False)),
            )

    def add_log(self, level: str, module: str, message: str) -> None:
        ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO logs (timestamp, level, module, message) VALUES (?, ?, ?, ?);",
                (ts, level[:16], module[:40], message[:400]),
            )

    def list_logs(self, limit: int = 150) -> List[Dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, timestamp, level, module, message FROM logs ORDER BY id DESC LIMIT ?;",
                (max(1, min(limit, 1000)),),
            ).fetchall()
            return [dict(r) for r in rows]

    def clear_logs(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM logs;")
