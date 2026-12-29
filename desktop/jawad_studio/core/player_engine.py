"""Thread-safe local audio playback engine with seamless A/B/C buffer switching."""
from __future__ import annotations

import threading
from typing import Optional

import numpy as np

try:
    import sounddevice as sd
except ImportError:  # pragma: no cover
    sd = None


class AudioPlayerEngine:
    """Plays mono float32 buffers locally via PortAudio/WASAPI with hot-swap A/B switching."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._samples = np.zeros(0, dtype=np.float32)
        self._samplerate = 48000
        self._pos = 0
        self._volume = 1.0
        self._loop = False
        self._playing = False
        self._stream = None

    @property
    def is_playing(self) -> bool:
        with self._lock:
            return self._playing

    @property
    def position_sec(self) -> float:
        with self._lock:
            if self._samplerate <= 0:
                return 0.0
            return self._pos / float(self._samplerate)

    @property
    def duration_sec(self) -> float:
        with self._lock:
            if self._samplerate <= 0 or self._samples.size == 0:
                return 0.0
            return self._samples.size / float(self._samplerate)

    def set_volume(self, volume: float) -> None:
        with self._lock:
            self._volume = max(0.0, min(1.5, float(volume)))

    def set_loop(self, enabled: bool) -> None:
        with self._lock:
            self._loop = bool(enabled)

    def set_buffer(self, samples: np.ndarray, samplerate: int, preserve_position: bool = True) -> None:
        arr = np.asarray(samples, dtype=np.float32).reshape(-1)
        with self._lock:
            old_ratio = (self._pos / float(self._samples.size)) if (preserve_position and self._samples.size > 0) else 0.0
            self._samples = arr
            self._samplerate = max(8000, int(samplerate))
            if preserve_position and arr.size > 0:
                self._pos = min(arr.size - 1, int(round(old_ratio * arr.size)))
            else:
                self._pos = 0

    def seek(self, sec: float) -> None:
        with self._lock:
            if self._samples.size == 0:
                self._pos = 0
                return
            frame = int(round(max(0.0, sec) * self._samplerate))
            self._pos = max(0, min(self._samples.size, frame))

    def play(self) -> None:
        if sd is None:
            raise RuntimeError("مكتبة sounddevice غير مثبتة على هذا الجهاز.")
        with self._lock:
            if self._samples.size == 0:
                return
            if self._pos >= self._samples.size:
                self._pos = 0
            sr = self._samplerate
            self._playing = True

        self._stop_stream_only()

        def callback(outdata, frames, _time_info, _status):
            with self._lock:
                if not self._playing or self._samples.size == 0:
                    outdata.fill(0)
                    return
                remaining = self._samples.size - self._pos
                if remaining <= 0:
                    if self._loop:
                        self._pos = 0
                        remaining = self._samples.size
                    else:
                        outdata.fill(0)
                        self._playing = False
                        raise sd.CallbackStop()
                take = min(frames, remaining)
                chunk = self._samples[self._pos : self._pos + take] * self._volume
                outdata[:take, 0] = chunk
                if take < frames:
                    if self._loop and self._samples.size > 0:
                        left = frames - take
                        wrap = min(left, self._samples.size)
                        outdata[take : take + wrap, 0] = self._samples[:wrap] * self._volume
                        if take + wrap < frames:
                            outdata[take + wrap :, 0] = 0
                        self._pos = wrap
                    else:
                        outdata[take:, 0] = 0
                        self._pos = self._samples.size
                        self._playing = False
                else:
                    self._pos += take

        self._stream = sd.OutputStream(
            samplerate=sr,
            channels=1,
            dtype="float32",
            callback=callback,
            blocksize=1024,
        )
        self._stream.start()

    def pause(self) -> None:
        with self._lock:
            self._playing = False
        self._stop_stream_only()

    def stop(self) -> None:
        with self._lock:
            self._playing = False
            self._pos = 0
        self._stop_stream_only()

    def _stop_stream_only(self) -> None:
        stream: Optional[object] = self._stream
        self._stream = None
        if stream is not None:
            try:
                stream.stop()
                stream.close()
            except Exception:
                pass
