"""Audio device discovery and hot-plug fallback manager for Windows 11 (WASAPI/PortAudio)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

try:
    import sounddevice as sd
except ImportError:  # pragma: no cover
    sd = None


@dataclass
class InputDeviceInfo:
    index: int
    name: str
    host_api: str
    max_input_channels: int
    default_samplerate: float
    is_default: bool


class AudioDeviceManager:
    """Discovers real audio input capabilities without assuming 48kHz/24-bit support."""

    def list_input_devices(self) -> List[InputDeviceInfo]:
        if sd is None:
            return []
        devices = sd.query_devices()
        host_apis = sd.query_hostapis()
        default_in = sd.default.device[0] if isinstance(sd.default.device, (list, tuple)) else sd.default.device

        results: List[InputDeviceInfo] = []
        for idx, dev in enumerate(devices):
            if int(dev.get("max_input_channels", 0)) <= 0:
                continue
            api_idx = int(dev.get("hostapi", 0))
            api_name = host_apis[api_idx]["name"] if 0 <= api_idx < len(host_apis) else "Unknown"
            results.append(
                InputDeviceInfo(
                    index=idx,
                    name=str(dev.get("name", f"Input {idx}")),
                    host_api=str(api_name),
                    max_input_channels=int(dev.get("max_input_channels", 1)),
                    default_samplerate=float(dev.get("default_samplerate", 44100.0)),
                    is_default=(idx == default_in),
                )
            )
        return results

    def pick_safe_device(self, preferred_name: Optional[str]) -> Optional[InputDeviceInfo]:
        devices = self.list_input_devices()
        if not devices:
            return None
        if preferred_name:
            for d in devices:
                if d.name == preferred_name:
                    return d
        for d in devices:
            if d.is_default:
                return d
        return devices[0]

    def supports_samplerate(self, device_index: int, samplerate: int, channels: int = 1) -> bool:
        if sd is None:
            return False
        try:
            sd.check_input_settings(device=device_index, channels=channels, samplerate=samplerate)
            return True
        except Exception:
            return False
