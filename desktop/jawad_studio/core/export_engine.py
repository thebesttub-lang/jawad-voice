"""Offline WAV/MP3 export engine using soundfile and bundled FFmpeg."""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path
from typing import Literal, Optional

import numpy as np
import soundfile as sf

Bitrate = Literal["128k", "192k", "256k", "320k"]


def find_ffmpeg_binary() -> Optional[Path]:
    """Locate bundled FFmpeg (PyInstaller or desktop/bin) or fall back to PATH."""
    candidates = []
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.append(Path(meipass) / "bin" / "ffmpeg.exe")
        candidates.append(Path(meipass) / "bin" / "ffmpeg")
    project_root = Path(__file__).resolve().parents[2]
    candidates.append(project_root / "bin" / "ffmpeg.exe")
    candidates.append(project_root / "bin" / "ffmpeg")
    for cand in candidates:
        if cand.exists() and cand.is_file():
            return cand
    found = shutil.which("ffmpeg")
    return Path(found) if found else None


def get_ffmpeg_version(ffmpeg_bin: Optional[Path] = None) -> Optional[str]:
    binary = ffmpeg_bin or find_ffmpeg_binary()
    if binary is None:
        return None
    try:
        proc = subprocess.run(
            [str(binary), "-version"],
            shell=False,
            capture_output=True,
            text=True,
            timeout=5,
        )
        if proc.returncode == 0:
            return (proc.stdout.splitlines() or [""])[0].strip()[:96]
    except Exception:
        return None
    return None


def export_wav(samples: np.ndarray, sr: int, out_path: Path, subtype: str = "PCM_24", allow_overwrite: bool = False) -> Path:
    if out_path.exists() and not allow_overwrite:
        raise FileExistsError(f"Refusing to overwrite existing file: {out_path}")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), samples, sr, subtype=subtype, format="WAV")
    return out_path


def export_mp3_ffmpeg(
    wav_input: Path,
    mp3_output: Path,
    ffmpeg_bin: Optional[Path] = None,
    bitrate: Bitrate = "192k",
    loudnorm: bool = False,
    allow_overwrite: bool = False,
) -> Path:
    binary = ffmpeg_bin or find_ffmpeg_binary()
    if binary is None or not binary.exists():
        raise FileNotFoundError("لم يتم العثور على FFmpeg. ضع ffmpeg.exe داخل desktop/bin/ أو ثبّته في PATH.")
    if mp3_output.exists() and not allow_overwrite:
        raise FileExistsError(f"Refusing to overwrite existing file: {mp3_output}")
    mp3_output.parent.mkdir(parents=True, exist_ok=True)

    cmd = [str(binary), "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav_input)]
    if loudnorm:
        cmd += ["-af", "loudnorm=I=-16:TP=-1.0:LRA=11"]
    cmd += ["-c:a", "libmp3lame", "-b:a", bitrate, str(mp3_output)]
    proc = subprocess.run(cmd, shell=False, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg export failed: {proc.stderr[:240]}")
    return mp3_output
