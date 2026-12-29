"""Local offline speech-to-text engine using faster-whisper (single-model policy)."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

try:
    from faster_whisper import WhisperModel
except ImportError:  # pragma: no cover
    WhisperModel = None


@dataclass
class TranscriptSegment:
    start_sec: float
    end_sec: float
    text: str


@dataclass
class TranscriptionResult:
    detected_language: str
    language_probability: Optional[float]
    dialect_note: str
    segments: List[TranscriptSegment]


class OfflineSpeechEngine:
    """Loads at most one local Whisper model in RAM at any time."""

    def __init__(self, models_dir: Path):
        self.models_dir = models_dir
        self._loaded_model_id: Optional[str] = None
        self._model = None

    def load_model(self, model_id: str, device: str = "cpu", compute_type: str = "int8") -> None:
        if WhisperModel is None:
            raise RuntimeError("faster-whisper is not installed.")
        if self._loaded_model_id == model_id and self._model is not None:
            return
        # Explicitly release previous model before loading a new one (4 GB RAM safety)
        self._model = None
        self._loaded_model_id = None
        local_path = self.models_dir / model_id
        if not local_path.exists():
            raise FileNotFoundError(
                f"Local model folder not found: {local_path}. Download weights during initial setup only."
            )
        self._model = WhisperModel(str(local_path), device=device, compute_type=compute_type, local_files_only=True)
        self._loaded_model_id = model_id

    def transcribe(
        self,
        audio_path: Path,
        model_id: str = "small",
        language: Optional[str] = None,
        initial_prompt: Optional[str] = None,
    ) -> TranscriptionResult:
        self.load_model(model_id)
        if not audio_path.exists():
            raise FileNotFoundError(f"Audio file not found: {audio_path}")

        segments_iter, info = self._model.transcribe(
            str(audio_path),
            language=language,
            task="transcribe",  # Never translate; keep spoken Arabic / Darija wording intact
            vad_filter=True,
            initial_prompt=initial_prompt or "تفريغ دقيق كما نطق المتحدث بالدارجة المغربية أو العربية الفصحى دون تحويل أو ترجمة.",
        )
        segments = [
            TranscriptSegment(start_sec=float(s.start), end_sec=float(s.end), text=s.text.strip())
            for s in segments_iter
            if s.text.strip()
        ]
        note = (
            "تصنيف الدارجة المغربية تقديري فقط ولا يُعدّ تشخيصاً مؤكداً."
            if info.language == "ar"
            else "اكتشاف اللغة من النموذج المحلي."
        )
        return TranscriptionResult(
            detected_language=str(info.language),
            language_probability=float(getattr(info, "language_probability", 0.0)),
            dialect_note=note,
            segments=segments,
        )

    @staticmethod
    def _fmt_srt(sec: float) -> str:
        ms = int(round(max(0.0, sec) * 1000))
        h, ms = divmod(ms, 3_600_000)
        m, ms = divmod(ms, 60_000)
        s, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    @classmethod
    def export_srt(cls, segments: List[TranscriptSegment], out_path: Path) -> None:
        lines = [
            f"{i}\n{cls._fmt_srt(seg.start_sec)} --> {cls._fmt_srt(seg.end_sec)}\n{seg.text}\n"
            for i, seg in enumerate(segments, start=1)
        ]
        out_path.write_text("\n".join(lines), encoding="utf-8")

    @classmethod
    def export_vtt(cls, segments: List[TranscriptSegment], out_path: Path) -> None:
        lines = ["WEBVTT", ""]
        for i, seg in enumerate(segments, start=1):
            start = cls._fmt_srt(seg.start_sec).replace(",", ".")
            end = cls._fmt_srt(seg.end_sec).replace(",", ".")
            lines.append(f"{i}\n{start} --> {end}\n{seg.text}\n")
        out_path.write_text("\n".join(lines), encoding="utf-8")
