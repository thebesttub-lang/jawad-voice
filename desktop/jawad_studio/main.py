"""Entry point for JAWAD VOICE STUDIO native Windows 11 PySide6 desktop app."""
from __future__ import annotations

import sys

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication

from jawad_studio.ui.main_window import MainWindow
from jawad_studio.ui.theme import STUDIO_QSS


def main() -> int:
    app = QApplication(sys.argv)
    app.setApplicationName("JAWAD VOICE STUDIO")
    app.setLayoutDirection(Qt.LayoutDirection.RightToLeft)
    app.setStyleSheet(STUDIO_QSS)
    win = MainWindow()
    win.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
