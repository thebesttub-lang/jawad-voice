"""Dark Professional Studio theme palette and Qt stylesheet for JAWAD VOICE STUDIO."""
from __future__ import annotations

PALETTE = {
    "bg": "#0b0e12",
    "surface": "#12171e",
    "surface_alt": "#18202a",
    "border": "#232e3b",
    "border_strong": "#2d3b4d",
    "text": "#eef2f6",
    "text_muted": "#8b9bb0",
    "emerald": "#10b981",
    "emerald_dark": "#059669",
    "cyan": "#06b6d4",
    "amber": "#f59e0b",
    "danger": "#ef4444",
}

STUDIO_QSS = f"""
QWidget {{
    background-color: {PALETTE["bg"]};
    color: {PALETTE["text"]};
    font-family: "Segoe UI", "IBM Plex Sans Arabic", "Tahoma", sans-serif;
    font-size: 13px;
}}

QMainWindow, QDialog {{
    background-color: {PALETTE["bg"]};
}}

QFrame#Sidebar {{
    background-color: #0e1319;
    border-left: 1px solid {PALETTE["border"]};
}}

QFrame#Card {{
    background-color: {PALETTE["surface"]};
    border: 1px solid {PALETTE["border"]};
    border-radius: 10px;
}}

QFrame#ActionBar {{
    background-color: #0f1b19;
    border: 1px solid #164e3e;
    border-radius: 10px;
}}

QFrame#BottomBar {{
    background-color: {PALETTE["surface"]};
    border-top: 1px solid {PALETTE["border_strong"]};
}}

QLabel#Title {{
    font-size: 20px;
    font-weight: 700;
    color: {PALETTE["text"]};
    background: transparent;
}}

QLabel#Subtitle {{
    font-size: 12px;
    color: {PALETTE["text_muted"]};
    background: transparent;
}}

QLabel#SectionTitle {{
    font-size: 14px;
    font-weight: 600;
    color: {PALETTE["text"]};
    background: transparent;
}}

QLabel#Brand {{
    font-size: 15px;
    font-weight: 700;
    color: {PALETTE["emerald"]};
    background: transparent;
}}

QLabel#MetricValue {{
    font-family: "Consolas", "IBM Plex Mono", monospace;
    font-size: 15px;
    font-weight: 700;
    color: {PALETTE["cyan"]};
    background: transparent;
}}

QPushButton {{
    background-color: {PALETTE["surface_alt"]};
    border: 1px solid {PALETTE["border_strong"]};
    border-radius: 7px;
    padding: 7px 14px;
    color: {PALETTE["text"]};
    font-weight: 500;
}}

QPushButton:hover {{
    background-color: #202b38;
    border-color: #3d5066;
}}

QPushButton:disabled {{
    color: #556477;
    background-color: #10151c;
    border-color: #1c2530;
}}

QPushButton#PrimaryBtn {{
    background-color: {PALETTE["emerald"]};
    border: 1px solid {PALETTE["emerald"]};
    color: #062119;
    font-weight: 700;
}}

QPushButton#PrimaryBtn:hover {{
    background-color: #34d399;
}}

QPushButton#DangerBtn {{
    background-color: #7f1d1d;
    border: 1px solid {PALETTE["danger"]};
    color: #fee2e2;
    font-weight: 700;
}}

QPushButton#DangerBtn:hover {{
    background-color: #991b1b;
}}

QPushButton#NavBtn {{
    background-color: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 10px 14px;
    text-align: right;
    color: {PALETTE["text_muted"]};
    font-size: 13px;
}}

QPushButton#NavBtn:hover {{
    background-color: {PALETTE["surface_alt"]};
    color: {PALETTE["text"]};
}}

QPushButton#NavBtn[active="true"] {{
    background-color: #102a24;
    border: 1px solid #165947;
    color: {PALETTE["emerald"]};
    font-weight: 700;
}}

QPushButton#SegBtn {{
    background-color: #0e1319;
    border: 1px solid {PALETTE["border"]};
    border-radius: 6px;
    padding: 6px 12px;
    color: {PALETTE["text_muted"]};
}}

QPushButton#SegBtn[active="true"] {{
    background-color: #102a24;
    border: 1px solid {PALETTE["emerald"]};
    color: {PALETTE["emerald"]};
    font-weight: 700;
}}

QComboBox, QLineEdit, QTextEdit, QPlainTextEdit, QSpinBox, QDoubleSpinBox {{
    background-color: #0d1218;
    border: 1px solid {PALETTE["border"]};
    border-radius: 6px;
    padding: 6px 9px;
    color: {PALETTE["text"]};
}}

QComboBox:focus, QLineEdit:focus, QTextEdit:focus, QPlainTextEdit:focus {{
    border-color: {PALETTE["emerald"]};
}}

QSlider::groove:horizontal {{
    height: 6px;
    background: #1d2633;
    border-radius: 3px;
}}

QSlider::sub-page:horizontal {{
    background: {PALETTE["emerald"]};
    border-radius: 3px;
}}

QSlider::handle:horizontal {{
    background: {PALETTE["text"]};
    border: 2px solid {PALETTE["emerald"]};
    width: 14px;
    height: 14px;
    margin: -5px 0;
    border-radius: 8px;
}}

QCheckBox {{
    spacing: 8px;
    color: {PALETTE["text"]};
    background: transparent;
}}

QTableWidget, QListWidget {{
    background-color: #0d1218;
    border: 1px solid {PALETTE["border"]};
    border-radius: 8px;
    gridline-color: {PALETTE["border"]};
    alternate-background-color: #111720;
}}

QHeaderView::section {{
    background-color: {PALETTE["surface_alt"]};
    color: {PALETTE["text_muted"]};
    border: none;
    border-bottom: 1px solid {PALETTE["border"]};
    padding: 7px;
    font-weight: 600;
}}

QScrollBar:vertical {{
    background: #0d1218;
    width: 10px;
}}

QScrollBar::handle:vertical {{
    background: #273342;
    border-radius: 5px;
    min-height: 24px;
}}
"""


def fmt_timecode(sec: float) -> str:
    total = max(0, int(sec))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"
