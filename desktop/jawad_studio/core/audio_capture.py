"""Thread-safe uncompressed WAV streaming capture engine with crash recovery."""
from __future__ import annotations

import math
import queue
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import numpy as np
import soundfile as sf

try:
    import sounddevice as sd
except ImportError:  # pragma: no cover
    sd = None


@dataclass
class MeterReading:
    peak_db: float
    rms_db: float
    is_clipping: bool
    elapsed_sec: float
    is_too_quiet: bool
    is_too_loud: bool


class AudioCaptureEngine:
    """Streams microphone PCM directly to disk (WAV) to avoid unbounded RAM usage."""

    def __init__(self, on_meter: Optional[Callable[[MeterReading], None]] = None, on_error: Optional[Callable[[str], None]] = None):
        self._on_meter = on_meter
        self._on_error = on_error
        self._q: "queue.Queue[np.ndarray]" = queue.Queue(maxsize=128)
        self._stream = None
        self._writer: Optional[sf.SoundFile] = None
        self._writer_thread: Optional[threading.Thread] = None
        self._running = threading.Event()
        self._paused = threading.Event()
        self._lock = threading.Lock()
        self._total_frames = 0
        self._samplerate = 48000
        self._output_path: Optional[Path] = None

    @staticmethod
    def _to_db(val: float) -> float:
        return max(-120.0, 20.0 * math.log10(max(abs(val), 1e-12)))

    def start(self, output_path: Path, device_index: Optional[int], samplerate: int = 48000, subtype: str = "PCM_24") -> None:
        if sd is None:
            raise RuntimeError("sounddevice is not installed on this system.")
        with self._lock:
            if self._running.is_set():
                raise RuntimeError("Recording is already active.")
            output_path.parent.mkdir(parents=True, exist_ok=True)
            if output_path.exists():
                raise FileExistsError(f"Refusing to overwrite existing recording: {output_path}")

            self._output_path = output_path
            self._samplerate = samplerate
            self._total_frames = 0
            self._paused.clear()
            self._running.set()

            self._writer = sf.SoundFile(str(output_path), mode="w", samplerate=samplerate, channels=1, subtype=subtype, format="WAV")
            self._writer_thread = threading.Thread(target=self._write_loop, daemon=True)
            self._writer_thread.start()

            def callback(indata, frames, _time_info, status):
                if status and self._on_error:
                    self._on_error(f"Audio stream warning: {status}")
                if not self._running.is_set() or self._paused.is_set():
                    return
                mono = np.copy(indata[:, 0])
                try:
                    self._q.put_nowait(mono)
                except queue.Full:
                    if self._on_error:
                        self._on_error("Capture buffer overflow — frame dropped.")
                self._total_frames += frames
                peak = float(np.max(np.abs(mono))) if mono.size else 0.0
                rms = float(np.sqrt(np.mean(mono * mono))) if mono.size else 0.0
                peak_db = self._to_db(peak)
                rms_db = self._to_db(rms)
                clipped = int(np.sum(np.abs(mono) >= 0.99)) >= 3
                if self._on_meter:
                    self._on_meter(
                        MeterReading(
                            peak_db=peak_db,
                            rms_db=rms_db,
                            is_clipping=clipped,
                            elapsed_sec=self._total_frames / float(self._samplerate),
                            is_too_quiet=(peak_db < -28.0),
                            is_too_loud=(peak_db > -1.0 or clipped),
                        )
                    )

            self._stream = sd.InputStream(
                device=device_index,
                samplerate=samplerate,
                channels=1,
                dtype="float32",
                callback=callback,
                blocksize=2048,
            )
            self._stream.start()

    def _write_loop(self) -> None:
        last_flush = time.monotonic()
        while self._running.is_set() or not self._q.empty():
            try:
                chunk = self._q.get(timeout=0.15)
                if self._writer is not None:
                    self._writer.write(chunk)
                    if time.monotonic() - last_flush >= 2.0:
                        self._writer.flush()
                        last_flush = time.monotonic()
            except queue.Empty:
                continue
            except Exception as exc:
                if self._on_error:
                    self._on_error(f"Disk write error: {exc}")
                break

    def pause(self) -> None:
        self._paused.set()

    def resume(self) -> None:
        self._paused.clear()

    def stop(self) -> Optional[Path]:
        with self._lock:
            self._running.clear()
            if self._stream is not None:
                try:
                    self._stream.stop()
                    self._stream.close()
                finally:
                    self._stream = None
            if self._writer_thread is not None:
                self._writer_thread.join(timeout=5.0)
                self._writer_thread = None
            if self._writer is not None:
                try:
                    self._writer.flush()
                    self._writer.close()
                finally:
                    self._writer = None
            return self._output_path
