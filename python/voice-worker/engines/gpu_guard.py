"""Live GPU memory & compute guardrail (strict <= 70% RTX 5080 ceiling).
- Caps PyTorch per-process CUDA allocator at 68% of VRAM (hard <= 70% ceiling)
- Serializes CUDA forward passes (max 1 active model op at a time) to avoid 95-100% SM spikes
- Polls system-wide GPU utilization & VRAM at 1 Hz via pynvml (or nvidia-smi fallback)
"""
from __future__ import annotations
import os
import subprocess
import threading
import time

if os.name == "nt":
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "max_split_size_mb:128")
else:
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True,max_split_size_mb:128")


def apply_vram_cap(max_fraction: float = 0.68) -> None:
    try:
        import torch
        if torch.cuda.is_available():
            capped = max(0.25, min(float(max_fraction), 0.70))
            torch.cuda.set_per_process_memory_fraction(capped, device=0)
            print(f"[gpu-guard] CUDA allocator capped at {int(capped * 100)}% of total VRAM", flush=True)
    except Exception as e:
        print(f"[gpu-guard] VRAM cap warning: {e}", flush=True)


class GpuGuard:
    """Monitors system-wide GPU util + VRAM and gates optional partials / escalations."""

    def __init__(self, partial_util_cap: int = 60, partial_vram_cap: int = 63, escalate_util_cap: int = 65, escalate_vram_cap: int = 66):
        self.partial_util_cap = partial_util_cap
        self.partial_vram_cap = partial_vram_cap
        self.escalate_util_cap = escalate_util_cap
        self.escalate_vram_cap = escalate_vram_cap
        self.exec_lock = threading.Lock()
        self._state_lock = threading.Lock()
        self._util_pct = 0
        self._vram_used_mb = 0
        self._vram_total_mb = 0
        self._nvml = None
        self._nvml_handle = None
        self._stop = threading.Event()
        self._init_nvml()
        self._sample_once()
        self._thread = threading.Thread(target=self._poll_loop, daemon=True)
        self._thread.start()

    def _init_nvml(self) -> None:
        try:
            import pynvml
            pynvml.nvmlInit()
            self._nvml = pynvml
            self._nvml_handle = pynvml.nvmlDeviceGetHandleByIndex(0)
        except Exception:
            self._nvml = None
            self._nvml_handle = None

    def _sample_once(self) -> None:
        util = 0
        used_mb = 0
        total_mb = 0
        if self._nvml is not None and self._nvml_handle is not None:
            try:
                rates = self._nvml.nvmlDeviceGetUtilizationRates(self._nvml_handle)
                mem = self._nvml.nvmlDeviceGetMemoryInfo(self._nvml_handle)
                util = int(rates.gpu)
                used_mb = int(mem.used / (1024 * 1024))
                total_mb = int(mem.total / (1024 * 1024))
            except Exception:
                pass
        else:
            try:
                out = subprocess.check_output(
                    ["nvidia-smi", "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
                    timeout=1.5,
                    creationflags=0x08000000 if os.name == "nt" else 0,
                    text=True,
                ).strip().splitlines()[0]
                parts = [p.strip() for p in out.split(",")]
                if len(parts) >= 3:
                    util = int(float(parts[0]))
                    used_mb = int(float(parts[1]))
                    total_mb = int(float(parts[2]))
            except Exception:
                pass

        if total_mb == 0:
            try:
                import torch
                if torch.cuda.is_available():
                    props = torch.cuda.get_device_properties(0)
                    total_mb = int(props.total_memory / (1024 * 1024))
                    used_mb = int(torch.cuda.memory_reserved(0) / (1024 * 1024))
            except Exception:
                pass

        with self._state_lock:
            self._util_pct = util
            self._vram_used_mb = used_mb
            if total_mb > 0:
                self._vram_total_mb = total_mb

    def _poll_loop(self) -> None:
        while not self._stop.is_set():
            self._sample_once()
            self._stop.wait(1.0)

    def snapshot(self) -> dict:
        with self._state_lock:
            vram_pct = round((self._vram_used_mb / self._vram_total_mb) * 100) if self._vram_total_mb else 0
            throttled = self._util_pct >= self.partial_util_cap or vram_pct >= self.partial_vram_cap
            return {
                "gpuUtilPct": self._util_pct,
                "vramUsedMb": self._vram_used_mb,
                "vramTotalMb": self._vram_total_mb,
                "vramPct": vram_pct,
                "gpuThrottled": throttled,
            }

    def allow_partial(self) -> bool:
        s = self.snapshot()
        return s["gpuUtilPct"] < self.partial_util_cap and s["vramPct"] < self.partial_vram_cap

    def allow_escalation(self) -> bool:
        s = self.snapshot()
        return s["gpuUtilPct"] < self.escalate_util_cap and s["vramPct"] < self.escalate_vram_cap

    def stop(self) -> None:
        self._stop.set()
        if self._nvml is not None:
            try:
                self._nvml.nvmlShutdown()
            except Exception:
                pass
