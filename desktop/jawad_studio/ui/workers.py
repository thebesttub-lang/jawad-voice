"""Background QThread workers so DSP, export, and Whisper never block the Qt UI."""
from __future__ import annotations

from pathlib import Path
from typing import Optional

import numpy as np
from PySide6.QtCore import QThread, Signal

from jawad_studio.core.dsp_engine import DspConfig, process_non_destructive
from jawad_studio.core.export_engine import Bitrate, export_mp3_ffmpeg, export_wav
from jawad_studio.core.speech_engine import OfflineSpeechEngine


class DspWorker(QThread):
    finishedOk = Signal(object, object)  # cleaned_samples, processed_samples
    failed = Signal(str)

    def __init__(self, original: np.ndarray, sr: int, cfg: DspConfig) -> None:
        super().__init__()
        self._original = original
        self._sr = sr
        self._cfg = cfg

    def run(self) -> None:
        try:
            cleaned_cfg = DspConfig(
                mode="clean_voice",
                noise_suppression=self._cfg.noise_suppression,
                high_pass_hz=self._cfg.high_pass_hz,
                agc_enabled=False,
                noise_gate_enabled=self._cfg.noise_gate_enabled,
                noise_gate_threshold_db=self._cfg.noise_gate_threshold_db,
                compressor_enabled=False,
                de_esser_enabled=False,
                limiter_ceiling_db=-0.5,
            )
            cleaned = process_non_destructive(self._original, self._sr, cleaned_cfg)
            processed = process_non_destructive(self._original, self._sr, self._cfg)
            self.finishedOk.emit(cleaned, processed)
        except Exception as exc:
            self.failed.emit(str(exc))


class ExportWorker(QThread):
    finishedOk = Signal(str)
    failed = Signal(str)

    def __init__(
        self,
        samples: np.ndarray,
        sr: int,
        out_path: Path,
        fmt_key: str,
        loudnorm: bool = False,
    ) -> None:
        super().__init__()
        self._samples = samples
        self._sr = sr
        self._out_path = out_path
        self._fmt_key = fmt_key
        self._loudnorm = loudnorm

    def run(self) -> None:
        tmp_wav: Optional[Path] = None
        try:
            if self._fmt_key.startswith("wav"):
                subtype = {"wav16": "PCM_16", "wav24": "PCM_24", "wav32f": "FLOAT"}.get(self._fmt_key, "PCM_24")
                export_wav(self._samples, self._sr, self._out_path, subtype=subtype, allow_overwrite=True)
            else:
                bitrate_map: dict[str, Bitrate] = {
                    "mp3_128": "128k",
                    "mp3_192": "192k",
                    "mp3_256": "256k",
                    "mp3_320": "320k",
                }
                br: Bitrate = bitrate_map.get(self._fmt_key, "192k")
                tmp_wav = self._out_path.with_suffix(".tmp_export.wav")
                export_wav(self._samples, self._sr, tmp_wav, subtype="PCM_24", allow_overwrite=True)
                export_mp3_ffmpeg(tmp_wav, self._out_path, bitrate=br, loudnorm=self._loudnorm, allow_overwrite=True)
            self.finishedOk.emit(str(self._out_path))
        except Exception as exc:
            self.failed.emit(str(exc))
        finally:
            if tmp_wav is not None and tmp_wav.exists():
                try:
                    tmp_wav.unlink()
                except Exception:
                    pass


class TranscribeWorker(QThread):
    finishedOk = Signal(object)  # TranscriptionResult
    failed = Signal(str)

    def __init__(
        self,
        engine: OfflineSpeechEngine,
        audio_path: Path,
        model_id: str,
        language: Optional[str],
        prompt: Optional[str],
    ) -> None:
        super().__init__()
        self._engine = engine
        self._audio_path = audio_path
        self._model_id = model_id
        self._language = language
        self._prompt = prompt

    def run(self) -> None:
        try:
            res = self._engine.transcribe(
                audio_path=self._audio_path,
                model_id=self._model_id,
                language=self._language,
                initial_prompt=self._prompt,
            )
            self.finishedOk.emit(res)
        except Exception as exc:
            self.failed.emit(str(exc))
