"""Full RTL Dark Studio MainWindow for JAWAD VOICE STUDIO (Windows 11 PySide6)."""
from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import soundfile as sf
from PySide6.QtCore import Qt, QTimer, Signal
from PySide6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDoubleSpinBox,
    QFileDialog,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QInputDialog,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QScrollArea,
    QSlider,
    QSpinBox,
    QStackedWidget,
    QTableWidget,
    QTableWidgetItem,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from jawad_studio.core.audio_capture import AudioCaptureEngine, MeterReading
from jawad_studio.core.device_manager import AudioDeviceManager
from jawad_studio.core.dsp_engine import STUDIO_PRESETS, DspConfig, analyze_audio, process_non_destructive
from jawad_studio.core.export_engine import export_wav, find_ffmpeg_binary, get_ffmpeg_version
from jawad_studio.core.library_db import StudioLibraryDB
from jawad_studio.core.player_engine import AudioPlayerEngine
from jawad_studio.core.speech_engine import OfflineSpeechEngine, TranscriptSegment
from jawad_studio.ui.theme import PALETTE, fmt_timecode
from jawad_studio.ui.waveform_widget import LevelMeterWidget, WaveformWidget
from jawad_studio.ui.workers import DspWorker, ExportWorker, TranscribeWorker

try:
    import psutil
except ImportError:  # pragma: no cover
    psutil = None

FORMAT_CHOICES: List[tuple[str, str, str]] = [
    ("wav24", "WAV 24-bit", "wav"),
    ("wav16", "WAV 16-bit", "wav"),
    ("wav32f", "WAV 32-bit Float", "wav"),
    ("mp3_192", "MP3 192 kbps", "mp3"),
    ("mp3_320", "MP3 320 kbps", "mp3"),
    ("mp3_128", "MP3 128 kbps", "mp3"),
    ("mp3_256", "MP3 256 kbps", "mp3"),
]

VERSION_LABELS: Dict[str, str] = {
    "original": "الأصلي",
    "cleaned": "المنظف",
    "processed": "المعالج",
}


class MainWindow(QMainWindow):
    """Complete offline Arabic voice recording, DSP, A/B compare, and transcription workstation."""

    meterUpdated = Signal(object)
    captureError = Signal(str)

    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("JAWAD VOICE STUDIO")
        self.setLayoutDirection(Qt.LayoutDirection.RightToLeft)
        self.resize(1340, 820)
        self.setMinimumSize(1020, 680)

        # Storage paths (non-destructive user Documents folder)
        self.data_dir = Path.home() / "Documents" / "JawadVoiceStudio"
        self.recordings_dir = self.data_dir / "recordings"
        self.recordings_dir.mkdir(parents=True, exist_ok=True)
        self.models_dir = self._resolve_models_dir()

        # Core local engines
        self.db = StudioLibraryDB(self.data_dir / "library.sqlite3")
        self.device_mgr = AudioDeviceManager()
        self.player = AudioPlayerEngine()
        self.speech = OfflineSpeechEngine(self.models_dir)
        self.capture = AudioCaptureEngine(
            on_meter=lambda reading: self.meterUpdated.emit(reading),
            on_error=lambda msg: self.captureError.emit(msg),
        )

        # Studio state
        self._active_rec: Optional[Dict] = None
        self._samplerate = 48000
        self._orig_samples: Optional[np.ndarray] = None
        self._cleaned_samples: Optional[np.ndarray] = None
        self._processed_samples: Optional[np.ndarray] = None
        self._active_version = "original"
        self._is_recording = False
        self._is_paused = False
        self._current_rec_path: Optional[Path] = None
        self._current_rec_title = ""
        self._current_rec_mic = ""
        self._transcript_segments: List[TranscriptSegment] = []
        self._workers: List[object] = []
        self._nav_buttons: List[QPushButton] = []

        self.meterUpdated.connect(self._on_meter_reading)
        self.captureError.connect(self._on_capture_error)

        self._build_ui()
        self._refresh_devices()
        self._refresh_library()
        self._refresh_diagnostics()
        self._log("info", "studio", "تم تشغيل JAWAD VOICE STUDIO محلياً دون اتصال خارجي.")

        # Poll playback cursor cleanly on the GUI thread
        self._timer = QTimer(self)
        self._timer.setInterval(80)
        self._timer.timeout.connect(self._tick_playback)
        self._timer.start()

    @staticmethod
    def _resolve_models_dir() -> Path:
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            cand = Path(meipass) / "models"
            if cand.exists():
                return cand
        return Path(__file__).resolve().parents[2] / "models"

    def _log(self, level: str, module: str, message: str) -> None:
        try:
            self.db.add_log(level, module, message)
        except Exception:
            pass
        if hasattr(self, "status_lbl"):
            self.status_lbl.setText(message)
        if hasattr(self, "logs_table"):
            self._refresh_logs()

    # ------------------------------------------------------------------ UI Shell
    def _build_ui(self) -> None:
        root = QWidget()
        outer = QVBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)

        body = QHBoxLayout()
        body.setContentsMargins(0, 0, 0, 0)
        body.setSpacing(0)

        # RTL Right Sidebar
        sidebar = QFrame()
        sidebar.setObjectName("Sidebar")
        sidebar.setFixedWidth(235)
        s_lay = QVBoxLayout(sidebar)
        s_lay.setContentsMargins(14, 18, 14, 16)
        s_lay.setSpacing(8)

        brand = QLabel("JAWAD VOICE STUDIO")
        brand.setObjectName("Brand")
        brand.setAlignment(Qt.AlignmentFlag.AlignRight)
        s_lay.addWidget(brand)

        sub = QLabel("محطة عمل صوتية محلية 100%")
        sub.setObjectName("Subtitle")
        sub.setAlignment(Qt.AlignmentFlag.AlignRight)
        s_lay.addWidget(sub)
        s_lay.addSpacing(14)

        nav_items = [
            "التسجيل",
            "المعالجة",
            "المقارنة A/B",
            "التفريغ النصي",
            "المكتبة",
            "الإعدادات والنماذج",
        ]
        for idx, label in enumerate(nav_items):
            btn = QPushButton(label)
            btn.setObjectName("NavBtn")
            btn.clicked.connect(lambda _checked=False, i=idx: self._switch_page(i))
            s_lay.addWidget(btn)
            self._nav_buttons.append(btn)

        s_lay.addStretch(1)
        priv = QLabel("الخصوصية: يعمل دون إنترنت ولا يرسل أي بيانات.")
        priv.setObjectName("Subtitle")
        priv.setWordWrap(True)
        s_lay.addWidget(priv)

        # Center stacked workspace
        self.pages = QStackedWidget()
        self.pages.addWidget(self._build_record_page())
        self.pages.addWidget(self._build_processing_page())
        self.pages.addWidget(self._build_compare_page())
        self.pages.addWidget(self._build_transcript_page())
        self.pages.addWidget(self._build_library_page())
        self.pages.addWidget(self._build_settings_page())

        body.addWidget(sidebar)
        body.addWidget(self.pages, 1)
        outer.addLayout(body, 1)

        # Persistent quick Play & Export bar
        self.bottom_bar = QFrame()
        self.bottom_bar.setObjectName("BottomBar")
        b_lay = QHBoxLayout(self.bottom_bar)
        b_lay.setContentsMargins(18, 10, 18, 10)
        b_lay.setSpacing(10)

        self.bb_play_btn = QPushButton("تشغيل")
        self.bb_play_btn.setObjectName("PrimaryBtn")
        self.bb_play_btn.clicked.connect(self._toggle_play)
        b_lay.addWidget(self.bb_play_btn)

        self.bb_title_lbl = QLabel("لا يوجد تسجيل نشط")
        self.bb_title_lbl.setStyleSheet("font-weight: 600; background: transparent;")
        b_lay.addWidget(self.bb_title_lbl)

        self.bb_time_lbl = QLabel("00:00 / 00:00")
        self.bb_time_lbl.setStyleSheet("font-family: Consolas, monospace; color: #8b9bb0; background: transparent;")
        b_lay.addWidget(self.bb_time_lbl)

        b_lay.addStretch(1)

        self.bb_ver_btns: Dict[str, QPushButton] = {}
        for key in ("original", "cleaned", "processed"):
            vb = QPushButton(VERSION_LABELS[key])
            vb.setObjectName("SegBtn")
            vb.clicked.connect(lambda _c=False, k=key: self._set_version(k))
            b_lay.addWidget(vb)
            self.bb_ver_btns[key] = vb

        self.bb_export_btn = QPushButton("تحميل WAV")
        self.bb_export_btn.clicked.connect(lambda: self._export_active("wav24"))
        b_lay.addWidget(self.bb_export_btn)

        self.status_lbl = QLabel("")
        self.status_lbl.setObjectName("Subtitle")
        b_lay.addWidget(self.status_lbl)

        self.bottom_bar.setVisible(False)
        outer.addWidget(self.bottom_bar)

        self.setCentralWidget(root)
        self._switch_page(0)
        self._sync_version_buttons()

    def _switch_page(self, index: int) -> None:
        self.pages.setCurrentIndex(index)
        for i, btn in enumerate(self._nav_buttons):
            btn.setProperty("active", "true" if i == index else "false")
            btn.style().unpolish(btn)
            btn.style().polish(btn)
        if index == 4:
            self._refresh_library()
        elif index == 5:
            self._refresh_diagnostics()
        self._update_bottom_bar_visibility()

    def _update_bottom_bar_visibility(self) -> None:
        has_rec = self._orig_samples is not None and self._orig_samples.size > 0
        on_compare = self.pages.currentIndex() == 2
        self.bottom_bar.setVisible(has_rec and not self._is_recording and not on_compare)

    @staticmethod
    def _wrap_scroll(widget: QWidget) -> QScrollArea:
        sc = QScrollArea()
        sc.setWidgetResizable(True)
        sc.setFrameShape(QFrame.Shape.NoFrame)
        sc.setWidget(widget)
        return sc

    @staticmethod
    def _make_card() -> tuple[QFrame, QVBoxLayout]:
        card = QFrame()
        card.setObjectName("Card")
        lay = QVBoxLayout(card)
        lay.setContentsMargins(16, 14, 16, 14)
        lay.setSpacing(10)
        return card, lay

    # ------------------------------------------------------------------ Page 1: Record
    def _build_record_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(16)

        title = QLabel("مساحة التسجيل المباشر")
        title.setObjectName("Title")
        sub = QLabel("تسجيل WAV غير مضغوط مباشرة على القرص لحماية الملفات عند الأعطال، دون تعديل النسخة الأصلية.")
        sub.setObjectName("Subtitle")
        lay.addWidget(title)
        lay.addWidget(sub)

        dev_card, d_lay = self._make_card()
        hdr = QHBoxLayout()
        t = QLabel("إعدادات الميكروفون والجلسة")
        t.setObjectName("SectionTitle")
        hdr.addWidget(t)
        hdr.addStretch(1)
        ref_btn = QPushButton("تحديث الأجهزة")
        ref_btn.clicked.connect(self._refresh_devices)
        hdr.addWidget(ref_btn)
        imp_btn = QPushButton("استيراد ملف WAV")
        imp_btn.clicked.connect(self._import_wav_file)
        hdr.addWidget(imp_btn)
        d_lay.addLayout(hdr)

        form = QGridLayout()
        form.addWidget(QLabel("عنوان التسجيل:"), 0, 0)
        self.rec_title_edit = QLineEdit()
        self.rec_title_edit.setPlaceholderText("مثال: تعليق وثائقي - الحلقة 1")
        form.addWidget(self.rec_title_edit, 0, 1)

        form.addWidget(QLabel("جهاز الإدخال:"), 1, 0)
        self.mic_combo = QComboBox()
        form.addWidget(self.mic_combo, 1, 1)

        form.addWidget(QLabel("معدل العينة:"), 2, 0)
        self.sr_combo = QComboBox()
        self.sr_combo.addItem("48000 Hz (موصى به للاستوديو)", 48000)
        self.sr_combo.addItem("44100 Hz", 44100)
        form.addWidget(self.sr_combo, 2, 1)

        form.addWidget(QLabel("عمق البت:"), 3, 0)
        self.bit_combo = QComboBox()
        self.bit_combo.addItem("24-bit WAV (PCM_24)", ("PCM_24", 24))
        self.bit_combo.addItem("16-bit WAV (PCM_16)", ("PCM_16", 16))
        self.bit_combo.addItem("32-bit Float WAV", ("FLOAT", 32))
        form.addWidget(self.bit_combo, 3, 1)
        d_lay.addLayout(form)
        lay.addWidget(dev_card)

        meter_card, m_lay = self._make_card()
        m_hdr = QHBoxLayout()
        self.rec_timer_lbl = QLabel("00:00")
        self.rec_timer_lbl.setStyleSheet("font-family: Consolas, monospace; font-size: 28px; font-weight: 700; color: #10b981; background: transparent;")
        m_hdr.addWidget(self.rec_timer_lbl)
        m_hdr.addStretch(1)
        self.meter_db_lbl = QLabel("Peak: -inf dB  |  RMS: -inf dB")
        self.meter_db_lbl.setStyleSheet("font-family: Consolas, monospace; color: #8b9bb0; background: transparent;")
        m_hdr.addWidget(self.meter_db_lbl)
        m_lay.addLayout(m_hdr)

        self.live_meter = LevelMeterWidget()
        m_lay.addWidget(self.live_meter)

        self.meter_hint_lbl = QLabel("جاهز للتسجيل المحلي.")
        self.meter_hint_lbl.setObjectName("Subtitle")
        m_lay.addWidget(self.meter_hint_lbl)

        btns = QHBoxLayout()
        self.rec_start_btn = QPushButton("بدء التسجيل")
        self.rec_start_btn.setObjectName("PrimaryBtn")
        self.rec_start_btn.clicked.connect(self._start_recording)
        btns.addWidget(self.rec_start_btn)

        self.rec_pause_btn = QPushButton("إيقاف مؤقت")
        self.rec_pause_btn.setEnabled(False)
        self.rec_pause_btn.clicked.connect(self._toggle_pause_recording)
        btns.addWidget(self.rec_pause_btn)

        self.rec_stop_btn = QPushButton("إنهاء وحفظ")
        self.rec_stop_btn.setObjectName("DangerBtn")
        self.rec_stop_btn.setEnabled(False)
        self.rec_stop_btn.clicked.connect(self._stop_recording)
        btns.addWidget(self.rec_stop_btn)
        btns.addStretch(1)
        m_lay.addLayout(btns)
        lay.addWidget(meter_card)

        wf_card, w_lay = self._make_card()
        wt = QLabel("معاينة التسجيل النشط")
        wt.setObjectName("SectionTitle")
        w_lay.addWidget(wt)
        self.rec_waveform = WaveformWidget()
        self.rec_waveform.seekRequested.connect(self._seek_ratio)
        w_lay.addWidget(self.rec_waveform)
        lay.addWidget(wf_card)

        lay.addStretch(1)
        return self._wrap_scroll(page)

    # ------------------------------------------------------------------ Page 2: Processing
    def _build_processing_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        title = QLabel("معالجة الصوت وتنقيته (غير تدميرية)")
        title.setObjectName("Title")
        sub = QLabel("النسخة الأصلية تبقى محفوظة دائماً. جرّب الإعدادات واستمع وحمّل النتيجة فوراً من الشريط أدناه.")
        sub.setObjectName("Subtitle")
        lay.addWidget(title)
        lay.addWidget(sub)

        # Direct Play & Download bar right below header
        bar = QFrame()
        bar.setObjectName("ActionBar")
        bl = QHBoxLayout(bar)
        bl.setContentsMargins(14, 10, 14, 10)
        bl.setSpacing(10)

        self.proc_ver_btns: Dict[str, QPushButton] = {}
        for key in ("original", "cleaned", "processed"):
            vb = QPushButton(VERSION_LABELS[key])
            vb.setObjectName("SegBtn")
            vb.clicked.connect(lambda _c=False, k=key: self._set_version(k))
            bl.addWidget(vb)
            self.proc_ver_btns[key] = vb

        bl.addStretch(1)

        self.proc_play_btn = QPushButton("تشغيل التسجيل")
        self.proc_play_btn.setObjectName("PrimaryBtn")
        self.proc_play_btn.clicked.connect(self._play_from_processing)
        bl.addWidget(self.proc_play_btn)

        self.proc_fmt_combo = QComboBox()
        for key, label, _ext in FORMAT_CHOICES:
            self.proc_fmt_combo.addItem(label, key)
        bl.addWidget(self.proc_fmt_combo)

        self.proc_dl_btn = QPushButton("تحميل التسجيل")
        self.proc_dl_btn.clicked.connect(lambda: self._export_active(str(self.proc_fmt_combo.currentData()), live_dsp=True))
        bl.addWidget(self.proc_dl_btn)
        lay.addWidget(bar)

        ctrl_card, c_lay = self._make_card()
        p_row = QHBoxLayout()
        p_row.addWidget(QLabel("قالب جاهز:"))
        self.preset_combo = QComboBox()
        for pkey, (plabel, _pcfg) in STUDIO_PRESETS.items():
            self.preset_combo.addItem(plabel, pkey)
        self.preset_combo.setCurrentIndex(2)
        self.preset_combo.currentIndexChanged.connect(self._apply_preset_selection)
        p_row.addWidget(self.preset_combo, 1)
        self.apply_dsp_btn = QPushButton("تطبيق وحفظ على التسجيل النشط")
        self.apply_dsp_btn.setObjectName("PrimaryBtn")
        self.apply_dsp_btn.clicked.connect(self._run_dsp_apply)
        p_row.addWidget(self.apply_dsp_btn)
        c_lay.addLayout(p_row)

        grid = QGridLayout()
        grid.setSpacing(10)

        grid.addWidget(QLabel("وضع المعالجة:"), 0, 0)
        self.dsp_mode_combo = QComboBox()
        self.dsp_mode_combo.addItem("بودكاست استوديو", "podcast_studio")
        self.dsp_mode_combo.addItem("صوت نقي", "clean_voice")
        self.dsp_mode_combo.addItem("الأصلي", "original")
        grid.addWidget(self.dsp_mode_combo, 0, 1)

        grid.addWidget(QLabel("تقليل الضوضاء:"), 0, 2)
        self.dsp_ns_combo = QComboBox()
        self.dsp_ns_combo.addItem("متوسط", "medium")
        self.dsp_ns_combo.addItem("منخفض", "low")
        self.dsp_ns_combo.addItem("عالٍ", "high")
        self.dsp_ns_combo.addItem("إيقاف", "off")
        grid.addWidget(self.dsp_ns_combo, 0, 3)

        grid.addWidget(QLabel("High-Pass (Hz):"), 1, 0)
        self.dsp_hp_spin = QSpinBox()
        self.dsp_hp_spin.setRange(0, 250)
        self.dsp_hp_spin.setValue(85)
        grid.addWidget(self.dsp_hp_spin, 1, 1)

        grid.addWidget(QLabel("سقف Limiter (dB):"), 1, 2)
        self.dsp_lim_spin = QDoubleSpinBox()
        self.dsp_lim_spin.setRange(-12.0, -0.1)
        self.dsp_lim_spin.setSingleStep(0.1)
        self.dsp_lim_spin.setValue(-1.0)
        grid.addWidget(self.dsp_lim_spin, 1, 3)

        self.dsp_gate_chk = QCheckBox("تفعيل بوابة الضوضاء (Noise Gate)")
        self.dsp_gate_chk.setChecked(True)
        grid.addWidget(self.dsp_gate_chk, 2, 0, 1, 2)

        grid.addWidget(QLabel("عتبة البوابة (dB):"), 2, 2)
        self.dsp_gate_spin = QDoubleSpinBox()
        self.dsp_gate_spin.setRange(-70.0, -20.0)
        self.dsp_gate_spin.setValue(-44.0)
        grid.addWidget(self.dsp_gate_spin, 2, 3)

        self.dsp_agc_chk = QCheckBox("تفعيل AGC (توازن الصوت التلقائي)")
        self.dsp_agc_chk.setChecked(True)
        grid.addWidget(self.dsp_agc_chk, 3, 0, 1, 2)

        grid.addWidget(QLabel("هدف AGC (dB):"), 3, 2)
        self.dsp_agc_spin = QDoubleSpinBox()
        self.dsp_agc_spin.setRange(-32.0, -8.0)
        self.dsp_agc_spin.setValue(-18.0)
        grid.addWidget(self.dsp_agc_spin, 3, 3)

        self.dsp_comp_chk = QCheckBox("تفعيل الضاغط الصوتي (Compressor)")
        self.dsp_comp_chk.setChecked(True)
        grid.addWidget(self.dsp_comp_chk, 4, 0, 1, 2)

        grid.addWidget(QLabel("نسبة الضغط (Ratio):"), 4, 2)
        self.dsp_comp_ratio = QDoubleSpinBox()
        self.dsp_comp_ratio.setRange(1.2, 8.0)
        self.dsp_comp_ratio.setSingleStep(0.1)
        self.dsp_comp_ratio.setValue(3.0)
        grid.addWidget(self.dsp_comp_ratio, 4, 3)

        self.dsp_deess_chk = QCheckBox("تفعيل De-Esser (تخفيف الصفير)")
        self.dsp_deess_chk.setChecked(True)
        grid.addWidget(self.dsp_deess_chk, 5, 0, 1, 2)

        self.dsp_loudnorm_chk = QCheckBox("تطبيع MP3 عند التصدير (-16 LUFS)")
        self.dsp_loudnorm_chk.setChecked(True)
        grid.addWidget(self.dsp_loudnorm_chk, 5, 2, 1, 2)

        c_lay.addLayout(grid)
        lay.addWidget(ctrl_card)

        self.proc_metrics_lbl = QLabel("قم بتسجيل صوت أو استيراد ملف WAV لعرض القياسات قبل وبعد المعالجة.")
        self.proc_metrics_lbl.setObjectName("Card")
        self.proc_metrics_lbl.setStyleSheet("padding: 12px; font-family: Consolas, monospace; color: #06b6d4;")
        lay.addWidget(self.proc_metrics_lbl)

        lay.addStretch(1)
        return self._wrap_scroll(page)

    # ------------------------------------------------------------------ Page 3: Compare A/B
    def _build_compare_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        title = QLabel("مشغل المقارنة A / B / C")
        title.setObjectName("Title")
        sub = QLabel("بدّل بين الأصلي والمنظف والمعالج فوراً دون إعادة مؤشر التشغيل.")
        sub.setObjectName("Subtitle")
        lay.addWidget(title)
        lay.addWidget(sub)

        card, c_lay = self._make_card()
        sw = QHBoxLayout()
        self.cmp_ver_btns: Dict[str, QPushButton] = {}
        for key in ("original", "cleaned", "processed"):
            vb = QPushButton(VERSION_LABELS[key])
            vb.setObjectName("SegBtn")
            vb.clicked.connect(lambda _c=False, k=key: self._set_version(k))
            sw.addWidget(vb)
            self.cmp_ver_btns[key] = vb
        sw.addStretch(1)
        self.cmp_time_lbl = QLabel("00:00 / 00:00")
        self.cmp_time_lbl.setStyleSheet("font-family: Consolas, monospace; color: #cbd5e1; background: transparent;")
        sw.addWidget(self.cmp_time_lbl)
        c_lay.addLayout(sw)

        self.cmp_waveform = WaveformWidget(accent=PALETTE["cyan"])
        self.cmp_waveform.seekRequested.connect(self._seek_ratio)
        c_lay.addWidget(self.cmp_waveform)

        transport = QHBoxLayout()
        self.cmp_play_btn = QPushButton("تشغيل")
        self.cmp_play_btn.setObjectName("PrimaryBtn")
        self.cmp_play_btn.clicked.connect(self._toggle_play)
        transport.addWidget(self.cmp_play_btn)

        stop_btn = QPushButton("إيقاف")
        stop_btn.clicked.connect(self._stop_playback)
        transport.addWidget(stop_btn)

        self.cmp_loop_chk = QCheckBox("تكرار")
        self.cmp_loop_chk.toggled.connect(self.player.set_loop)
        transport.addWidget(self.cmp_loop_chk)

        transport.addWidget(QLabel("الصوت:"))
        self.vol_slider = QSlider(Qt.Orientation.Horizontal)
        self.vol_slider.setRange(0, 130)
        self.vol_slider.setValue(100)
        self.vol_slider.setFixedWidth(130)
        self.vol_slider.valueChanged.connect(lambda v: self.player.set_volume(v / 100.0))
        transport.addWidget(self.vol_slider)

        transport.addStretch(1)

        self.cmp_fmt_combo = QComboBox()
        for key, label, _ext in FORMAT_CHOICES:
            self.cmp_fmt_combo.addItem(label, key)
        transport.addWidget(self.cmp_fmt_combo)

        self.cmp_dl_btn = QPushButton("تحميل النسخة")
        self.cmp_dl_btn.clicked.connect(lambda: self._export_active(str(self.cmp_fmt_combo.currentData())))
        transport.addWidget(self.cmp_dl_btn)
        c_lay.addLayout(transport)
        lay.addWidget(card)

        # Side-by-side metrics
        m_card, m_lay = self._make_card()
        m_title = QLabel("مقارنة القياسات الصوتية")
        m_title.setObjectName("SectionTitle")
        m_lay.addWidget(m_title)
        self.cmp_metrics_table = QTableWidget(4, 4)
        self.cmp_metrics_table.setHorizontalHeaderLabels(["المقياس", "الأصلي", "المنظف", "المعالج"])
        self.cmp_metrics_table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.cmp_metrics_table.verticalHeader().setVisible(False)
        for r, name in enumerate(["Peak (dBFS)", "RMS (dBFS)", "أرضية الضوضاء (dB)", "LUFS تقريبي"]):
            self.cmp_metrics_table.setItem(r, 0, QTableWidgetItem(name))
        self.cmp_metrics_table.setMaximumHeight(180)
        m_lay.addWidget(self.cmp_metrics_table)
        lay.addWidget(m_card)

        lay.addStretch(1)
        return self._wrap_scroll(page)

    # ------------------------------------------------------------------ Page 4: Transcription
    def _build_transcript_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        title = QLabel("التفريغ النصي المحلي (faster-whisper Offline)")
        title.setObjectName("Title")
        sub = QLabel("يعمل دون إنترنت بشرط وضع أوزان النموذج داخل مجلد models/ أثناء الإعداد الأولي فقط.")
        sub.setObjectName("Subtitle")
        lay.addWidget(title)
        lay.addWidget(sub)

        cfg_card, c_lay = self._make_card()
        row = QHBoxLayout()
        row.addWidget(QLabel("النموذج:"))
        self.tr_model_combo = QComboBox()
        for mid in ("small", "medium", "base", "tiny"):
            self.tr_model_combo.addItem(mid, mid)
        row.addWidget(self.tr_model_combo)

        row.addWidget(QLabel("اللغة:"))
        self.tr_lang_combo = QComboBox()
        self.tr_lang_combo.addItem("تلقائي", None)
        self.tr_lang_combo.addItem("العربية / الدارجة المغربية", "ar")
        self.tr_lang_combo.addItem("الفرنسية", "fr")
        self.tr_lang_combo.addItem("الإنجليزية", "en")
        row.addWidget(self.tr_lang_combo)

        self.tr_run_btn = QPushButton("بدء التفريغ المحلي")
        self.tr_run_btn.setObjectName("PrimaryBtn")
        self.tr_run_btn.clicked.connect(self._run_transcription)
        row.addWidget(self.tr_run_btn)
        row.addStretch(1)
        c_lay.addLayout(row)

        self.tr_prompt_edit = QLineEdit("تفريغ دقيق كما نطق المتحدث بالدارجة المغربية أو العربية الفصحى دون تحويل أو ترجمة.")
        c_lay.addWidget(self.tr_prompt_edit)
        self.tr_note_lbl = QLabel("تنبيه: تصنيف الدارجة المغربية تقديري فقط ويُنصح بمراجعة النص يدوياً.")
        self.tr_note_lbl.setObjectName("Subtitle")
        c_lay.addWidget(self.tr_note_lbl)
        lay.addWidget(cfg_card)

        self.tr_text_edit = QTextEdit()
        self.tr_text_edit.setPlaceholderText("سيظهر النص المفرّغ هنا ويمكنك تعديله مباشرة أو تصديره إلى TXT / SRT / VTT...")
        lay.addWidget(self.tr_text_edit, 1)

        ex_row = QHBoxLayout()
        for label, ext in [("تصدير TXT", "txt"), ("تصدير SRT", "srt"), ("تصدير VTT", "vtt")]:
            b = QPushButton(label)
            b.clicked.connect(lambda _c=False, e=ext: self._export_transcript(e))
            ex_row.addWidget(b)
        ex_row.addStretch(1)
        lay.addLayout(ex_row)
        return page

    # ------------------------------------------------------------------ Page 5: Library
    def _build_library_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        hdr = QHBoxLayout()
        title = QLabel("مكتبة التسجيلات المحلية (SQLite)")
        title.setObjectName("Title")
        hdr.addWidget(title)
        hdr.addStretch(1)
        open_btn = QPushButton("فتح مجلد التسجيلات")
        open_btn.clicked.connect(self._open_recordings_folder)
        hdr.addWidget(open_btn)
        lay.addLayout(hdr)

        self.lib_search = QLineEdit()
        self.lib_search.setPlaceholderText("ابحث باسم التسجيل...")
        self.lib_search.textChanged.connect(self._refresh_library)
        lay.addWidget(self.lib_search)

        self.lib_table = QTableWidget(0, 5)
        self.lib_table.setHorizontalHeaderLabels(["العنوان", "المدة", "الصيغة", "الحالة", "التاريخ"])
        self.lib_table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        self.lib_table.setSelectionBehavior(QTableWidget.SelectionBehavior.SelectRows)
        self.lib_table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.lib_table.setAlternatingRowColors(True)
        lay.addWidget(self.lib_table, 1)

        actions = QHBoxLayout()
        load_btn = QPushButton("تحميل في الاستوديو")
        load_btn.setObjectName("PrimaryBtn")
        load_btn.clicked.connect(self._load_selected_library_item)
        actions.addWidget(load_btn)

        ren_btn = QPushButton("إعادة تسمية")
        ren_btn.clicked.connect(self._rename_selected_library_item)
        actions.addWidget(ren_btn)

        del_btn = QPushButton("حذف من القائمة")
        del_btn.setObjectName("DangerBtn")
        del_btn.clicked.connect(self._delete_selected_library_item)
        actions.addWidget(del_btn)
        actions.addStretch(1)
        lay.addLayout(actions)
        return page

    # ------------------------------------------------------------------ Page 6: Settings
    def _build_settings_page(self) -> QWidget:
        page = QWidget()
        lay = QVBoxLayout(page)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        hdr = QHBoxLayout()
        title = QLabel("الإعدادات وتشخيص البيئة المحلية")
        title.setObjectName("Title")
        hdr.addWidget(title)
        hdr.addStretch(1)
        rb = QPushButton("إعادة الفحص")
        rb.clicked.connect(self._refresh_diagnostics)
        hdr.addWidget(rb)
        lay.addLayout(hdr)

        self.diag_lbl = QLabel("")
        self.diag_lbl.setObjectName("Card")
        self.diag_lbl.setWordWrap(True)
        self.diag_lbl.setStyleSheet("padding: 14px; line-height: 1.5;")
        lay.addWidget(self.diag_lbl)

        l_hdr = QHBoxLayout()
        lt = QLabel("سجل الأحداث المحلي (خالي من البيانات الصوتية)")
        lt.setObjectName("SectionTitle")
        l_hdr.addWidget(lt)
        l_hdr.addStretch(1)
        cb = QPushButton("مسح السجل")
        cb.clicked.connect(self._clear_logs)
        l_hdr.addWidget(cb)
        lay.addLayout(l_hdr)

        self.logs_table = QTableWidget(0, 4)
        self.logs_table.setHorizontalHeaderLabels(["الوقت", "المستوى", "الوحدة", "الرسالة"])
        self.logs_table.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        self.logs_table.verticalHeader().setVisible(False)
        self.logs_table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        lay.addWidget(self.logs_table, 1)
        return page

    # ------------------------------------------------------------------ Actions
    def _refresh_devices(self) -> None:
        self.mic_combo.clear()
        devices = self.device_mgr.list_input_devices()
        if not devices:
            self.mic_combo.addItem("لا يوجد ميكروفون مكتشف حالياً", None)
            return
        default_idx = 0
        for i, d in enumerate(devices):
            tag = " (الافتراضي)" if d.is_default else ""
            self.mic_combo.addItem(f"{d.name} — {d.host_api}{tag}", d.index)
            if d.is_default:
                default_idx = i
        self.mic_combo.setCurrentIndex(default_idx)

    def _start_recording(self) -> None:
        dev_idx = self.mic_combo.currentData()
        if dev_idx is None:
            QMessageBox.warning(self, "تنبيه", "لم يتم العثور على ميكروفون جاهز للتسجيل.")
            return
        self.player.stop()
        sr = int(self.sr_combo.currentData())
        subtype, _bits = self.bit_combo.currentData()
        if not self.device_mgr.supports_samplerate(int(dev_idx), sr, 1):
            sr = 44100
        rec_id = str(uuid.uuid4())[:8]
        title = self.rec_title_edit.text().strip() or f"تسجيل {datetime.now().strftime('%Y-%m-%d %H-%M')}"
        out_path = self.recordings_dir / f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{rec_id}_original.wav"
        try:
            self.capture.start(out_path, device_index=int(dev_idx), samplerate=sr, subtype=subtype)
        except Exception as exc:
            QMessageBox.critical(self, "خطأ في التسجيل", f"تعذر بدء التسجيل:\n{exc}")
            self._log("error", "capture", f"تعذر بدء التسجيل: {exc}")
            return

        self._is_recording = True
        self._is_paused = False
        self._samplerate = sr
        self._current_rec_path = out_path
        self._current_rec_title = title
        self._current_rec_mic = self.mic_combo.currentText()
        self.rec_start_btn.setEnabled(False)
        self.rec_pause_btn.setEnabled(True)
        self.rec_pause_btn.setText("إيقاف مؤقت")
        self.rec_stop_btn.setEnabled(True)
        self.meter_hint_lbl.setText("جارٍ التسجيل المحلي المباشر إلى القرص...")
        self._update_bottom_bar_visibility()
        self._log("info", "capture", f"بدأ التسجيل: {title} ({sr} Hz / {subtype})")

    def _toggle_pause_recording(self) -> None:
        if not self._is_recording:
            return
        if self._is_paused:
            self.capture.resume()
            self._is_paused = False
            self.rec_pause_btn.setText("إيقاف مؤقت")
            self.meter_hint_lbl.setText("تم استئناف التسجيل...")
        else:
            self.capture.pause()
            self._is_paused = True
            self.rec_pause_btn.setText("استئناف")
            self.meter_hint_lbl.setText("التسجيل متوقف مؤقتاً.")

    def _stop_recording(self) -> None:
        if not self._is_recording:
            return
        saved = self.capture.stop()
        self._is_recording = False
        self._is_paused = False
        self.rec_start_btn.setEnabled(True)
        self.rec_pause_btn.setEnabled(False)
        self.rec_pause_btn.setText("إيقاف مؤقت")
        self.rec_stop_btn.setEnabled(False)
        self.live_meter.set_levels(-120.0, -120.0, False)

        if saved and saved.exists():
            try:
                data, sr = sf.read(str(saved), dtype="float32")
                if data.ndim > 1:
                    data = data[:, 0]
                duration = data.size / float(sr) if sr else 0.0
                _subtype, bits = self.bit_combo.currentData()
                rec = {
                    "id": str(uuid.uuid4()),
                    "title": self._current_rec_title,
                    "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "duration_sec": duration,
                    "sample_rate": int(sr),
                    "bit_depth": int(bits),
                    "size_bytes": saved.stat().st_size,
                    "microphone_name": self._current_rec_mic,
                    "original_path": str(saved),
                    "cleaned_path": None,
                    "processed_path": None,
                    "processing_status": "original_only",
                    "transcription_status": "none",
                    "detected_language": None,
                    "transcript": [],
                }
                self.db.upsert_recording(rec)
                self._load_recording_record(rec)
                self.meter_hint_lbl.setText(f"تم حفظ النسخة الأصلية بنجاح ({fmt_timecode(duration)}).")
                self._log("info", "capture", f"تم حفظ التسجيل: {rec['title']}")
            except Exception as exc:
                QMessageBox.warning(self, "خطأ", f"تعذر قراءة التسجيل المحفوظ:\n{exc}")
        self._update_bottom_bar_visibility()

    def _on_meter_reading(self, r: MeterReading) -> None:
        self.live_meter.set_levels(r.peak_db, r.rms_db, r.is_clipping)
        self.rec_timer_lbl.setText(fmt_timecode(r.elapsed_sec))
        self.meter_db_lbl.setText(f"Peak: {r.peak_db:.1f} dB  |  RMS: {r.rms_db:.1f} dB")
        if r.is_clipping:
            self.meter_hint_lbl.setText("تحذير: يوجد تشويه/قطع (Clipping) — اخفض حساسية الميكروفون.")
        elif r.is_too_quiet:
            self.meter_hint_lbl.setText("الصوت منخفض جداً — اقترب قليلاً من الميكروفون.")
        else:
            self.meter_hint_lbl.setText("مستوى الصوت ممتاز ومناسب للتسجيل.")

    def _on_capture_error(self, msg: str) -> None:
        self._log("warn", "capture", msg)

    def _import_wav_file(self) -> None:
        path_str, _ = QFileDialog.getOpenFileName(self, "اختر ملف WAV محلي", "", "WAV Files (*.wav)")
        if not path_str:
            return
        src = Path(path_str)
        dest = self.recordings_dir / f"{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}_original.wav"
        try:
            shutil.copy2(src, dest)
            data, sr = sf.read(str(dest), dtype="float32")
            if data.ndim > 1:
                data = data[:, 0]
            rec = {
                "id": str(uuid.uuid4()),
                "title": src.stem,
                "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "duration_sec": data.size / float(sr) if sr else 0.0,
                "sample_rate": int(sr),
                "bit_depth": 24,
                "size_bytes": dest.stat().st_size,
                "microphone_name": "ملف مستورد",
                "original_path": str(dest),
                "cleaned_path": None,
                "processed_path": None,
                "processing_status": "original_only",
                "transcription_status": "none",
                "detected_language": None,
                "transcript": [],
            }
            self.db.upsert_recording(rec)
            self._load_recording_record(rec)
            self._log("info", "library", f"تم استيراد الملف: {src.name}")
        except Exception as exc:
            QMessageBox.critical(self, "خطأ في الاستيراد", str(exc))

    def _load_recording_record(self, rec: Dict) -> None:
        orig_path = Path(rec["original_path"])
        if not orig_path.exists():
            QMessageBox.warning(self, "ملف مفقود", f"لم يتم العثور على الملف الأصلي:\n{orig_path}")
            return
        data, sr = sf.read(str(orig_path), dtype="float32")
        if data.ndim > 1:
            data = data[:, 0]
        self._active_rec = rec
        self._samplerate = int(sr)
        self._orig_samples = data
        self._cleaned_samples = None
        self._processed_samples = None

        c_path = rec.get("cleaned_path")
        if c_path and Path(c_path).exists():
            cd, _ = sf.read(c_path, dtype="float32")
            self._cleaned_samples = cd[:, 0] if cd.ndim > 1 else cd

        p_path = rec.get("processed_path")
        if p_path and Path(p_path).exists():
            pd, _ = sf.read(p_path, dtype="float32")
            self._processed_samples = pd[:, 0] if pd.ndim > 1 else pd

        segs = rec.get("transcript") or []
        self._transcript_segments = [
            TranscriptSegment(float(s.get("start_sec", 0)), float(s.get("end_sec", 0)), str(s.get("text", "")))
            for s in segs
        ]
        self.tr_text_edit.setPlainText("\n".join(s.text for s in self._transcript_segments))

        self.bb_title_lbl.setText(rec["title"])
        self._active_version = "processed" if self._processed_samples is not None else "original"
        self.player.set_buffer(self._get_version_samples(self._active_version), self._samplerate, preserve_position=False)
        self._sync_waveforms_and_metrics()
        self._sync_version_buttons()
        self._update_bottom_bar_visibility()

    def _current_dsp_config(self) -> DspConfig:
        return DspConfig(
            mode=self.dsp_mode_combo.currentData(),
            noise_suppression=self.dsp_ns_combo.currentData(),
            high_pass_hz=float(self.dsp_hp_spin.value()),
            agc_enabled=self.dsp_agc_chk.isChecked(),
            agc_target_db=float(self.dsp_agc_spin.value()),
            noise_gate_enabled=self.dsp_gate_chk.isChecked(),
            noise_gate_threshold_db=float(self.dsp_gate_spin.value()),
            compressor_enabled=self.dsp_comp_chk.isChecked(),
            compressor_ratio=float(self.dsp_comp_ratio.value()),
            de_esser_enabled=self.dsp_deess_chk.isChecked(),
            limiter_ceiling_db=float(self.dsp_lim_spin.value()),
        )

    def _apply_preset_selection(self) -> None:
        pkey = str(self.preset_combo.currentData())
        if pkey not in STUDIO_PRESETS:
            return
        _label, cfg = STUDIO_PRESETS[pkey]
        self._set_combo_data(self.dsp_mode_combo, cfg.mode)
        self._set_combo_data(self.dsp_ns_combo, cfg.noise_suppression)
        self.dsp_hp_spin.setValue(int(cfg.high_pass_hz))
        self.dsp_agc_chk.setChecked(cfg.agc_enabled)
        self.dsp_agc_spin.setValue(cfg.agc_target_db)
        self.dsp_gate_chk.setChecked(cfg.noise_gate_enabled)
        self.dsp_gate_spin.setValue(cfg.noise_gate_threshold_db)
        self.dsp_comp_chk.setChecked(cfg.compressor_enabled)
        self.dsp_comp_ratio.setValue(cfg.compressor_ratio)
        self.dsp_deess_chk.setChecked(cfg.de_esser_enabled)
        self.dsp_lim_spin.setValue(cfg.limiter_ceiling_db)

    @staticmethod
    def _set_combo_data(combo: QComboBox, target: object) -> None:
        for i in range(combo.count()):
            if combo.itemData(i) == target:
                combo.setCurrentIndex(i)
                return

    def _run_dsp_apply(self) -> None:
        if self._orig_samples is None or self._active_rec is None:
            QMessageBox.information(self, "تنبيه", "سجّل صوتاً أو اختر تسجيلاً من المكتبة أولاً.")
            return
        self.apply_dsp_btn.setEnabled(False)
        self.apply_dsp_btn.setText("جارٍ المعالجة...")
        worker = DspWorker(self._orig_samples, self._samplerate, self._current_dsp_config())
        worker.finishedOk.connect(self._on_dsp_finished)
        worker.failed.connect(self._on_dsp_failed)
        self._workers.append(worker)
        worker.start()

    def _on_dsp_finished(self, cleaned: np.ndarray, processed: np.ndarray) -> None:
        self.apply_dsp_btn.setEnabled(True)
        self.apply_dsp_btn.setText("تطبيق وحفظ على التسجيل النشط")
        self._cleaned_samples = cleaned
        self._processed_samples = processed
        if self._active_rec is not None:
            base = Path(self._active_rec["original_path"]).stem.replace("_original", "")
            c_path = self.recordings_dir / f"{base}_cleaned.wav"
            p_path = self.recordings_dir / f"{base}_processed.wav"
            export_wav(cleaned, self._samplerate, c_path, subtype="PCM_24", allow_overwrite=True)
            export_wav(processed, self._samplerate, p_path, subtype="PCM_24", allow_overwrite=True)
            self._active_rec["cleaned_path"] = str(c_path)
            self._active_rec["processed_path"] = str(p_path)
            self._active_rec["processing_status"] = "processed"
            self.db.upsert_recording(self._active_rec)
        self._set_version("processed")
        self._sync_waveforms_and_metrics()
        self._log("info", "dsp", "تم تطبيق المعالجة غير التدميرية وحفظ النسختين المنظفة والمعالجة.")

    def _on_dsp_failed(self, msg: str) -> None:
        self.apply_dsp_btn.setEnabled(True)
        self.apply_dsp_btn.setText("تطبيق وحفظ على التسجيل النشط")
        QMessageBox.critical(self, "خطأ في المعالجة", msg)
        self._log("error", "dsp", msg)

    def _get_version_samples(self, version: str, live_dsp: bool = False) -> np.ndarray:
        if self._orig_samples is None:
            return np.zeros(0, dtype=np.float32)
        if version == "original":
            return self._orig_samples
        if version == "cleaned":
            return self._cleaned_samples if self._cleaned_samples is not None else self._orig_samples
        if live_dsp:
            return process_non_destructive(self._orig_samples, self._samplerate, self._current_dsp_config())
        return self._processed_samples if self._processed_samples is not None else process_non_destructive(self._orig_samples, self._samplerate, self._current_dsp_config())

    def _set_version(self, version: str) -> None:
        self._active_version = version
        samples = self._get_version_samples(version)
        self.player.set_buffer(samples, self._samplerate, preserve_position=True)
        self._sync_waveforms_and_metrics()
        self._sync_version_buttons()

    def _sync_version_buttons(self) -> None:
        for group in (self.proc_ver_btns, self.cmp_ver_btns, self.bb_ver_btns):
            for key, btn in group.items():
                btn.setProperty("active", "true" if key == self._active_version else "false")
                btn.style().unpolish(btn)
                btn.style().polish(btn)

    def _play_from_processing(self) -> None:
        if self._orig_samples is None:
            QMessageBox.information(self, "تنبيه", "سجّل صوتاً أو اختر تسجيلاً من المكتبة أولاً.")
            return
        if self.player.is_playing:
            self.player.pause()
            self._sync_play_labels()
            return
        samples = self._get_version_samples(self._active_version, live_dsp=(self._active_version == "processed"))
        self.player.set_buffer(samples, self._samplerate, preserve_position=True)
        try:
            self.player.play()
        except Exception as exc:
            QMessageBox.warning(self, "خطأ في التشغيل", str(exc))
        self._sync_play_labels()

    def _toggle_play(self) -> None:
        if self._orig_samples is None:
            QMessageBox.information(self, "تنبيه", "لا يوجد تسجيل محمّل للتشغيل حالياً.")
            return
        if self.player.is_playing:
            self.player.pause()
        else:
            try:
                self.player.play()
            except Exception as exc:
                QMessageBox.warning(self, "خطأ في التشغيل", str(exc))
        self._sync_play_labels()

    def _stop_playback(self) -> None:
        self.player.stop()
        self.rec_waveform.set_progress(0.0)
        self.cmp_waveform.set_progress(0.0)
        self._sync_play_labels()

    def _seek_ratio(self, ratio: float) -> None:
        dur = self.player.duration_sec
        if dur > 0:
            self.player.seek(ratio * dur)
            self.rec_waveform.set_progress(ratio)
            self.cmp_waveform.set_progress(ratio)

    def _tick_playback(self) -> None:
        dur = self.player.duration_sec
        pos = self.player.position_sec
        if dur > 0:
            ratio = pos / dur
            self.rec_waveform.set_progress(ratio)
            self.cmp_waveform.set_progress(ratio)
            tc = f"{fmt_timecode(pos)} / {fmt_timecode(dur)}"
            self.cmp_time_lbl.setText(tc)
            self.bb_time_lbl.setText(tc)
        self._sync_play_labels()

    def _sync_play_labels(self) -> None:
        playing = self.player.is_playing
        self.proc_play_btn.setText("إيقاف مؤقت" if playing else "تشغيل التسجيل")
        self.cmp_play_btn.setText("إيقاف مؤقت" if playing else "تشغيل")
        self.bb_play_btn.setText("إيقاف" if playing else "تشغيل")

    def _sync_waveforms_and_metrics(self) -> None:
        if self._orig_samples is None:
            return
        cur = self._get_version_samples(self._active_version)
        self.rec_waveform.set_samples(cur)
        self.cmp_waveform.set_samples(cur)

        orig_m = analyze_audio(self._orig_samples, self._samplerate)
        clean_m = analyze_audio(self._cleaned_samples, self._samplerate) if self._cleaned_samples is not None else None
        proc_m = analyze_audio(self._processed_samples, self._samplerate) if self._processed_samples is not None else None

        self.proc_metrics_lbl.setText(
            f"الأصلي: Peak {orig_m.peak_db:.1f} dB | Noise {orig_m.noise_floor_db:.1f} dB | LUFS≈ {orig_m.approx_lufs:.1f}"
            + (f"    ||    المعالج: Peak {proc_m.peak_db:.1f} dB | Noise {proc_m.noise_floor_db:.1f} dB | LUFS≈ {proc_m.approx_lufs:.1f}" if proc_m else "")
        )

        rows = [
            (orig_m.peak_db, clean_m.peak_db if clean_m else None, proc_m.peak_db if proc_m else None),
            (orig_m.rms_db, clean_m.rms_db if clean_m else None, proc_m.rms_db if proc_m else None),
            (orig_m.noise_floor_db, clean_m.noise_floor_db if clean_m else None, proc_m.noise_floor_db if proc_m else None),
            (orig_m.approx_lufs, clean_m.approx_lufs if clean_m else None, proc_m.approx_lufs if proc_m else None),
        ]
        for r_idx, triple in enumerate(rows):
            for c_idx, val in enumerate(triple, start=1):
                txt = "—" if val is None else f"{val:.1f}"
                self.cmp_metrics_table.setItem(r_idx, c_idx, QTableWidgetItem(txt))

    def _export_active(self, fmt_key: str, live_dsp: bool = False) -> None:
        if self._orig_samples is None or self._active_rec is None:
            QMessageBox.information(self, "تنبيه", "لا يوجد تسجيل محمّل للتصدير.")
            return
        ext = "mp3" if fmt_key.startswith("mp3") else "wav"
        default_name = f"{self._active_rec['title']}-{self._active_version}-{fmt_key}.{ext}"
        out_str, _ = QFileDialog.getSaveFileName(
            self,
            "حفظ النسخة المصدّرة",
            str(self.recordings_dir / default_name),
            f"{ext.upper()} Files (*.{ext})",
        )
        if not out_str:
            return
        samples = self._get_version_samples(self._active_version, live_dsp=live_dsp and self._active_version == "processed")
        worker = ExportWorker(samples, self._samplerate, Path(out_str), fmt_key, loudnorm=self.dsp_loudnorm_chk.isChecked())
        worker.finishedOk.connect(lambda p: self._on_export_ok(p))
        worker.failed.connect(lambda e: self._on_export_fail(e))
        self._workers.append(worker)
        self.status_lbl.setText("جارٍ التصدير...")
        worker.start()

    def _on_export_ok(self, out_path: str) -> None:
        self._log("info", "export", f"تم تصدير الملف بنجاح: {Path(out_path).name}")
        QMessageBox.information(self, "تم التصدير", f"تم حفظ الملف بنجاح في:\n{out_path}")

    def _on_export_fail(self, err: str) -> None:
        self._log("error", "export", err)
        QMessageBox.critical(self, "خطأ في التصدير", err)

    def _run_transcription(self) -> None:
        if self._active_rec is None:
            QMessageBox.information(self, "تنبيه", "اختر أو سجّل صوتاً أولاً قبل التفريغ.")
            return
        audio_path = Path(
            self._active_rec.get("processed_path")
            or self._active_rec.get("cleaned_path")
            or self._active_rec["original_path"]
        )
        self.tr_run_btn.setEnabled(False)
        self.tr_run_btn.setText("جارٍ التفريغ...")
        worker = TranscribeWorker(
            self.speech,
            audio_path,
            str(self.tr_model_combo.currentData()),
            self.tr_lang_combo.currentData(),
            self.tr_prompt_edit.text().strip() or None,
        )
        worker.finishedOk.connect(self._on_transcribe_ok)
        worker.failed.connect(self._on_transcribe_fail)
        self._workers.append(worker)
        worker.start()

    def _on_transcribe_ok(self, res) -> None:
        self.tr_run_btn.setEnabled(True)
        self.tr_run_btn.setText("بدء التفريغ المحلي")
        self._transcript_segments = list(res.segments)
        self.tr_text_edit.setPlainText("\n".join(s.text for s in res.segments))
        self.tr_note_lbl.setText(f"اللغة المكتشفة: {res.detected_language} — {res.dialect_note}")
        if self._active_rec is not None:
            self._active_rec["transcription_status"] = "completed"
            self._active_rec["detected_language"] = res.detected_language
            self._active_rec["transcript"] = [
                {"start_sec": s.start_sec, "end_sec": s.end_sec, "text": s.text} for s in res.segments
            ]
            self.db.upsert_recording(self._active_rec)
        self._log("info", "whisper", f"تم التفريغ المحلي بنجاح ({len(res.segments)} مقطع).")

    def _on_transcribe_fail(self, err: str) -> None:
        self.tr_run_btn.setEnabled(True)
        self.tr_run_btn.setText("بدء التفريغ المحلي")
        self._log("error", "whisper", err)
        QMessageBox.warning(self, "التفريغ المحلي", f"{err}\n\nضع أوزان النموذج داخل:\n{self.models_dir}")

    def _export_transcript(self, ext: str) -> None:
        if not self.tr_text_edit.toPlainText().strip() and not self._transcript_segments:
            QMessageBox.information(self, "تنبيه", "لا يوجد نص لتصديره بعد.")
            return
        name = (self._active_rec["title"] if self._active_rec else "transcript") + f".{ext}"
        out_str, _ = QFileDialog.getSaveFileName(self, "تصدير النص", str(self.recordings_dir / name), f"{ext.upper()} Files (*.{ext})")
        if not out_str:
            return
        out = Path(out_str)
        if ext == "txt":
            out.write_text(self.tr_text_edit.toPlainText(), encoding="utf-8")
        elif ext == "srt":
            segs = self._transcript_segments or [TranscriptSegment(0.0, 5.0, self.tr_text_edit.toPlainText())]
            OfflineSpeechEngine.export_srt(segs, out)
        else:
            segs = self._transcript_segments or [TranscriptSegment(0.0, 5.0, self.tr_text_edit.toPlainText())]
            OfflineSpeechEngine.export_vtt(segs, out)
        self._log("info", "export", f"تم تصدير التفريغ النصي: {out.name}")

    def _refresh_library(self) -> None:
        query = self.lib_search.text().strip().lower() if hasattr(self, "lib_search") else ""
        recs = self.db.list_recordings()
        if query:
            recs = [r for r in recs if query in r["title"].lower()]
        self._lib_cache = recs
        self.lib_table.setRowCount(len(recs))
        for i, r in enumerate(recs):
            self.lib_table.setItem(i, 0, QTableWidgetItem(r["title"]))
            self.lib_table.setItem(i, 1, QTableWidgetItem(fmt_timecode(r["duration_sec"])))
            self.lib_table.setItem(i, 2, QTableWidgetItem(f"{r['sample_rate']} Hz / {r['bit_depth']}-bit"))
            status = "معالج" if r["processing_status"] == "processed" else "أصلي فقط"
            self.lib_table.setItem(i, 3, QTableWidgetItem(status))
            self.lib_table.setItem(i, 4, QTableWidgetItem(str(r["created_at"]).replace("T", " ")))

    def _selected_lib_record(self) -> Optional[Dict]:
        row = self.lib_table.currentRow()
        if row < 0 or row >= len(getattr(self, "_lib_cache", [])):
            return None
        return self._lib_cache[row]

    def _load_selected_library_item(self) -> None:
        rec = self._selected_lib_record()
        if rec is None:
            return
        self._load_recording_record(rec)
        self._switch_page(1)

    def _rename_selected_library_item(self) -> None:
        rec = self._selected_lib_record()
        if rec is None:
            return
        new_name, ok = QInputDialog.getText(self, "إعادة تسمية التسجيل", "الاسم الجديد:", text=rec["title"])
        if ok and new_name.strip():
            self.db.rename_recording(rec["id"], new_name.strip())
            if self._active_rec and self._active_rec["id"] == rec["id"]:
                self._active_rec["title"] = new_name.strip()
                self.bb_title_lbl.setText(new_name.strip())
            self._refresh_library()

    def _delete_selected_library_item(self) -> None:
        rec = self._selected_lib_record()
        if rec is None:
            return
        ans = QMessageBox.question(
            self,
            "تأكيد الحذف",
            f"هل تريد إزالة '{rec['title']}' من المكتبة؟ (لن يُحذف الملف الصوتي الأصلي من القرص لضمان سلامة بياناتك.)",
        )
        if ans == QMessageBox.StandardButton.Yes:
            self.db.delete_recording(rec["id"])
            self._refresh_library()

    def _open_recordings_folder(self) -> None:
        if sys.platform.startswith("win"):
            os.startfile(str(self.recordings_dir))  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(self.recordings_dir)])
        else:
            subprocess.Popen(["xdg-open", str(self.recordings_dir)])

    def _refresh_diagnostics(self) -> None:
        ff = find_ffmpeg_binary()
        ff_ver = get_ffmpeg_version(ff) if ff else None
        disk = shutil.disk_usage(self.data_dir)
        free_gb = disk.free / (1024 ** 3)
        mem_txt = "غير متاح"
        if psutil is not None:
            vm = psutil.virtual_memory()
            mem_txt = f"{vm.available / (1024**3):.1f} / {vm.total / (1024**3):.1f} GB متاح"
        models = []
        if self.models_dir.exists():
            models = [p.name for p in self.models_dir.iterdir() if p.is_dir() and not p.name.startswith(".")]
        self.diag_lbl.setText(
            f"النظام: {platform.system()} {platform.release()} ({platform.machine()})\n"
            f"الذاكرة (RAM): {mem_txt}\n"
            f"المساحة الحرة: {free_gb:.1f} GB\n"
            f"مجلد التسجيلات: {self.recordings_dir}\n"
            f"FFmpeg: {ff_ver if ff_ver else 'غير متاح (تصدير WAV يعمل، MP3 يحتاج FFmpeg)'}\n"
            f"نماذج Whisper المحلية المثبتة ({self.models_dir}): {', '.join(models) if models else 'لا يوجد نماذج مثبتة بعد'}"
        )
        self._refresh_logs()

    def _refresh_logs(self) -> None:
        logs = self.db.list_logs(120)
        self.logs_table.setRowCount(len(logs))
        for i, entry in enumerate(logs):
            self.logs_table.setItem(i, 0, QTableWidgetItem(str(entry["timestamp"]).replace("T", " ")))
            self.logs_table.setItem(i, 1, QTableWidgetItem(entry["level"]))
            self.logs_table.setItem(i, 2, QTableWidgetItem(entry["module"]))
            self.logs_table.setItem(i, 3, QTableWidgetItem(entry["message"]))

    def _clear_logs(self) -> None:
        self.db.clear_logs()
        self._refresh_logs()

    def closeEvent(self, event) -> None:
        self._timer.stop()
        if self._is_recording:
            try:
                self.capture.stop()
            except Exception:
                pass
        self.player.stop()
        for w in self._workers:
            if hasattr(w, "isRunning") and w.isRunning():
                w.wait(1500)
        super().closeEvent(event)
