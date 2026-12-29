"""Non-destructive offline DSP engine using NumPy & SciPy."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np
from scipy import signal

Mode = Literal["original", "clean_voice", "podcast_studio"]
NoiseLevel = Literal["off", "low", "medium", "high"]


@dataclass
class DspConfig:
    mode: Mode = "podcast_studio"
    noise_suppression: NoiseLevel = "medium"
    high_pass_hz: float = 85.0
    agc_enabled: bool = True
    agc_target_db: float = -18.0
    agc_max_gain_db: float = 10.0
    noise_gate_enabled: bool = True
    noise_gate_threshold_db: float = -44.0
    compressor_enabled: bool = True
    compressor_threshold_db: float = -19.0
    compressor_ratio: float = 3.0
    de_esser_enabled: bool = True
    limiter_ceiling_db: float = -1.0
    target_lufs: float = -16.0


def db_to_lin(db: float) -> float:
    return float(10.0 ** (db / 20.0))


def lin_to_db(val: float) -> float:
    return float(20.0 * np.log10(max(abs(val), 1e-12)))


def high_pass(samples: np.ndarray, sr: int, cutoff_hz: float) -> np.ndarray:
    if cutoff_hz <= 0 or samples.size == 0:
        return samples.copy()
    sos = signal.butter(2, min(cutoff_hz, sr * 0.45) / (sr / 2.0), btype="highpass", output="sos")
    return signal.sosfilt(sos, samples).astype(np.float32)


def estimate_noise_floor_db(samples: np.ndarray, sr: int) -> float:
    frame = max(128, int(sr * 0.025))
    n = samples.size // frame
    if n <= 0:
        return -90.0
    trimmed = samples[: n * frame].reshape(n, frame)
    rms = np.sqrt(np.mean(trimmed ** 2, axis=1))
    dbs = 20.0 * np.log10(np.maximum(rms, 1e-12))
    return float(np.percentile(dbs, 15))


def noise_suppress_adaptive(samples: np.ndarray, sr: int, level: NoiseLevel) -> np.ndarray:
    """Adaptive soft-knee spectral/frame suppression. Never replaces RNNoise when installed."""
    if level == "off" or samples.size == 0:
        return samples.copy()
    params = {
        "low": (5.0, 9.0),
        "medium": (8.0, 15.0),
        "high": (11.0, 22.0),
    }[level]
    margin_db, reduction_db = params
    work = high_pass(samples, sr, 65.0)
    floor_db = estimate_noise_floor_db(work, sr)
    thresh_db = np.clip(floor_db + margin_db, -62.0, -28.0)
    min_gain = db_to_lin(-reduction_db)

    frame = max(64, int(sr * 0.015))
    gains = np.ones(work.size, dtype=np.float32)
    for start in range(0, work.size, frame):
        end = min(work.size, start + frame)
        rms_db = lin_to_db(float(np.sqrt(np.mean(work[start:end] ** 2))))
        if rms_db < thresh_db - 3.0:
            gains[start:end] = min_gain
        elif rms_db < thresh_db + 3.0:
            t = (rms_db - (thresh_db - 3.0)) / 6.0
            gains[start:end] = min_gain + (1.0 - min_gain) * t

    win = np.hanning(max(5, int(sr * 0.01)))
    win /= np.sum(win)
    smooth = np.convolve(gains, win, mode="same")
    return (work * smooth).astype(np.float32)


def soft_limiter(samples: np.ndarray, ceiling_db: float = -1.0) -> np.ndarray:
    ceiling = db_to_lin(ceiling_db)
    return np.clip(samples, -ceiling, ceiling).astype(np.float32)


def noise_gate(samples: np.ndarray, sr: int, threshold_db: float = -44.0) -> np.ndarray:
    """Smooth frame-based noise gate to attenuate silence between phrases."""
    if samples.size == 0:
        return samples.copy()
    frame = max(64, int(sr * 0.02))
    floor_gain = db_to_lin(-28.0)
    gains = np.ones(samples.size, dtype=np.float32)
    for start in range(0, samples.size, frame):
        end = min(samples.size, start + frame)
        rms_db = lin_to_db(float(np.sqrt(np.mean(samples[start:end] ** 2))))
        if rms_db < threshold_db - 4.0:
            gains[start:end] = floor_gain
        elif rms_db < threshold_db:
            t = (rms_db - (threshold_db - 4.0)) / 4.0
            gains[start:end] = floor_gain + (1.0 - floor_gain) * t
    win = np.hanning(max(5, int(sr * 0.012)))
    win /= np.sum(win)
    smooth = np.convolve(gains, win, mode="same")
    return (samples * smooth).astype(np.float32)


def de_esser(samples: np.ndarray, sr: int, threshold_db: float = -24.0) -> np.ndarray:
    """Simple split-band sibilance attenuation above 4.8 kHz."""
    if samples.size == 0 or sr < 12000:
        return samples.copy()
    cutoff = min(4800.0, sr * 0.42)
    sos_hi = signal.butter(2, cutoff / (sr / 2.0), btype="highpass", output="sos")
    hi = signal.sosfilt(sos_hi, samples).astype(np.float32)
    lo = (samples - hi).astype(np.float32)
    thresh = db_to_lin(threshold_db)
    mag = np.abs(hi)
    over = mag > thresh
    hi[over] = np.sign(hi[over]) * (thresh + (mag[over] - thresh) * 0.35)
    return (lo + hi).astype(np.float32)


@dataclass
class AudioMetrics:
    peak_db: float
    rms_db: float
    noise_floor_db: float
    approx_lufs: float
    duration_sec: float


def analyze_audio(samples: np.ndarray, sr: int) -> AudioMetrics:
    if samples.size == 0 or sr <= 0:
        return AudioMetrics(-120.0, -120.0, -120.0, -120.0, 0.0)
    peak = float(np.max(np.abs(samples)))
    rms = float(np.sqrt(np.mean(samples ** 2)))
    peak_db = lin_to_db(peak)
    rms_db = lin_to_db(rms)
    noise_db = estimate_noise_floor_db(samples, sr)
    approx_lufs = max(-70.0, rms_db - 0.691)
    return AudioMetrics(
        peak_db=peak_db,
        rms_db=rms_db,
        noise_floor_db=noise_db,
        approx_lufs=approx_lufs,
        duration_sec=samples.size / float(sr),
    )


STUDIO_PRESETS: dict[str, tuple[str, DspConfig]] = {
    "original": ("الأصلي (بدون معالجة)", DspConfig(mode="original", noise_suppression="off", high_pass_hz=0.0, agc_enabled=False, noise_gate_enabled=False, compressor_enabled=False, de_esser_enabled=False)),
    "clean_voice": ("صوت نقي للتعليق", DspConfig(mode="clean_voice", noise_suppression="medium", high_pass_hz=85.0, agc_enabled=True, noise_gate_enabled=True, compressor_enabled=False, de_esser_enabled=True)),
    "podcast_studio": ("بودكاست استوديو", DspConfig(mode="podcast_studio", noise_suppression="medium", high_pass_hz=85.0, agc_enabled=True, noise_gate_enabled=True, compressor_enabled=True, compressor_ratio=3.2, de_esser_enabled=True, limiter_ceiling_db=-1.0)),
    "documentary": ("وثائقي دافئ", DspConfig(mode="podcast_studio", noise_suppression="low", high_pass_hz=70.0, agc_enabled=True, agc_target_db=-17.0, noise_gate_enabled=False, compressor_enabled=True, compressor_ratio=2.5, de_esser_enabled=True, limiter_ceiling_db=-1.0)),
    "noisy_room": ("عزل غرفة صاخبة", DspConfig(mode="podcast_studio", noise_suppression="high", high_pass_hz=100.0, agc_enabled=True, noise_gate_enabled=True, noise_gate_threshold_db=-39.0, compressor_enabled=True, compressor_ratio=3.5, de_esser_enabled=True, limiter_ceiling_db=-1.0)),
}


def process_non_destructive(original: np.ndarray, sr: int, cfg: DspConfig) -> np.ndarray:
    """Always returns a new array; never mutates the caller's original recording buffer."""
    if cfg.mode == "original":
        return original.astype(np.float32, copy=True)
    buf = original.astype(np.float32, copy=True)
    buf = high_pass(buf, sr, cfg.high_pass_hz)
    buf = noise_suppress_adaptive(buf, sr, cfg.noise_suppression)

    if cfg.noise_gate_enabled:
        buf = noise_gate(buf, sr, cfg.noise_gate_threshold_db)

    if cfg.agc_enabled:
        rms_db = lin_to_db(float(np.sqrt(np.mean(buf ** 2))))
        gain_db = float(np.clip(cfg.agc_target_db - rms_db, -12.0, cfg.agc_max_gain_db))
        buf = buf * db_to_lin(gain_db)

    if cfg.mode == "podcast_studio" and cfg.compressor_enabled:
        thresh = db_to_lin(cfg.compressor_threshold_db)
        mag = np.abs(buf)
        over = mag > thresh
        ratio = max(1.0, cfg.compressor_ratio)
        buf[over] = np.sign(buf[over]) * (thresh + (mag[over] - thresh) / ratio)

    if cfg.de_esser_enabled:
        buf = de_esser(buf, sr)

    return soft_limiter(buf, cfg.limiter_ceiling_db)
