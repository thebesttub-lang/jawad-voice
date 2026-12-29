"""Custom QPainter waveform and audio level meter widgets."""
from __future__ import annotations

import numpy as np
from PySide6.QtCore import Qt, Signal
from PySide6.QtGui import QColor, QMouseEvent, QPainter, QPen
from PySide6.QtWidgets import QWidget

from jawad_studio.ui.theme import PALETTE


class WaveformWidget(QWidget):
    """Renders a mono waveform with click-to-seek and playhead cursor."""

    seekRequested = Signal(float)  # normalized ratio 0.0..1.0

    def __init__(self, accent: str = PALETTE["emerald"], parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._peaks = np.zeros(0, dtype=np.float32)
        self._progress = 0.0
        self._accent = QColor(accent)
        self.setMinimumHeight(130)
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def set_accent(self, hex_color: str) -> None:
        self._accent = QColor(hex_color)
        self.update()

    def set_samples(self, samples: np.ndarray | None, bins: int = 360) -> None:
        if samples is None or samples.size == 0:
            self._peaks = np.zeros(0, dtype=np.float32)
            self.update()
            return
        arr = np.asarray(samples, dtype=np.float32).reshape(-1)
        bins = max(32, min(bins, arr.size))
        chunk = max(1, arr.size // bins)
        usable = arr[: bins * chunk].reshape(bins, chunk)
        self._peaks = np.max(np.abs(usable), axis=1).astype(np.float32)
        self.update()

    def set_progress(self, ratio: float) -> None:
        self._progress = max(0.0, min(1.0, float(ratio)))
        self.update()

    def mousePressEvent(self, event: QMouseEvent) -> None:
        if event.button() == Qt.MouseButton.LeftButton and self.width() > 0:
            ratio = max(0.0, min(1.0, event.position().x() / float(self.width())))
            self.seekRequested.emit(ratio)
        super().mousePressEvent(event)

    def paintEvent(self, _event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, False)
        w = self.width()
        h = self.height()
        mid = h / 2.0

        painter.fillRect(0, 0, w, h, QColor("#0d1218"))
        painter.setPen(QPen(QColor(PALETTE["border"]), 1))
        painter.drawRect(0, 0, w - 1, h - 1)
        painter.drawLine(0, int(mid), w, int(mid))

        if self._peaks.size == 0:
            painter.setPen(QColor(PALETTE["text_muted"]))
            painter.drawText(self.rect(), Qt.AlignmentFlag.AlignCenter, "لا توجد موجة صوتية محمّلة حالياً")
            return

        n = self._peaks.size
        step = w / float(n)
        bar_w = max(1, int(step * 0.68))
        played_x = int(self._progress * w)

        for i, val in enumerate(self._peaks):
            x = int(i * step)
            amp = max(2.0, float(val) * (h * 0.44))
            color = self._accent if x <= played_x else QColor("#354559")
            painter.fillRect(x, int(mid - amp), bar_w, int(amp * 2), color)

        painter.setPen(QPen(QColor("#eef2f6"), 2))
        painter.drawLine(played_x, 0, played_x, h)


class LevelMeterWidget(QWidget):
    """Real-time horizontal dBFS Peak/RMS level meter with clipping warning."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._peak_db = -120.0
        self._rms_db = -120.0
        self._clipping = False
        self.setFixedHeight(32)

    def set_levels(self, peak_db: float, rms_db: float, clipping: bool = False) -> None:
        self._peak_db = max(-120.0, min(0.0, float(peak_db)))
        self._rms_db = max(-120.0, min(0.0, float(rms_db)))
        self._clipping = bool(clipping)
        self.update()

    @staticmethod
    def _norm(db: float) -> float:
        return max(0.0, min(1.0, (db + 60.0) / 60.0))

    def paintEvent(self, _event) -> None:
        painter = QPainter(self)
        w = self.width()
        h = self.height()
        painter.fillRect(0, 0, w, h, QColor("#0d1218"))
        painter.setPen(QPen(QColor(PALETTE["border"]), 1))
        painter.drawRect(0, 0, w - 1, h - 1)

        rms_w = int(self._norm(self._rms_db) * (w - 4))
        peak_x = int(self._norm(self._peak_db) * (w - 4))

        bar_color = QColor(PALETTE["danger"] if self._clipping or self._peak_db > -1.0 else PALETTE["emerald"])
        painter.fillRect(2, 6, rms_w, h - 12, bar_color)

        if self._peak_db > -59.0:
            peak_color = QColor(PALETTE["danger"] if self._clipping else PALETTE["amber"])
            painter.fillRect(max(2, peak_x - 2), 4, 3, h - 8, peak_color)
