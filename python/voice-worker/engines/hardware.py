"""GPU/VRAM detection & automatic profile selection (RTX 5080 sm_120 vs GTX 1650 sm_75 vs CPU)."""
from __future__ import annotations
from dataclasses import dataclass


@dataclass
class HardwareProfile:
    gpu_name: str
    compute_cap: str
    vram_total_mb: int
    vram_used_mb: int
    active_profile: str
    device: str
    dtype_str: str
    has_sm120: bool


def detect_hardware(requested: str = "auto", models_dir: str | None = None) -> HardwareProfile:
    try:
        import torch
        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            name = props.name
            cap = f"{props.major}.{props.minor}"
            total_mb = int(props.total_memory / (1024 * 1024))
            used_mb = int(torch.cuda.memory_allocated(0) / (1024 * 1024))
            archs = torch.cuda.get_arch_list() if hasattr(torch.cuda, "get_arch_list") else []
            has_sm120 = "sm_120" in archs or props.major < 12
            if requested == "auto":
                if total_mb >= 12000:
                    has_indic = False
                    if models_dir:
                        try:
                            from engines.model_paths import has_local_model
                            has_indic = has_local_model("bodhan-ai/indic-transcribe-core", models_dir)
                        except Exception:
                            has_indic = False
                    prof = "rtx5080-best" if has_indic else "ultra-rtx5080"
                elif total_mb >= 7000:
                    prof = "fast-dual"
                else:
                    prof = "dev-4gb"
            else:
                prof = requested
            # Turing (GTX 1650 / sm_75) overflows fp16 Whisper SDPA; use fp32 (<1 GB for whisper-small, 5x faster).
            # Ampere / Ada / Blackwell (RTX 30xx / 40xx / 5080) use bfloat16 natively with full fp32 dynamic range.
            dtype_str = "bfloat16" if props.major >= 8 else "float32"
            return HardwareProfile(
                gpu_name=name,
                compute_cap=cap,
                vram_total_mb=total_mb,
                vram_used_mb=used_mb,
                active_profile=prof,
                device="cuda:0",
                dtype_str=dtype_str,
                has_sm120=has_sm120,
            )
    except Exception:
        pass

    return HardwareProfile(
        gpu_name="CPU",
        compute_cap="",
        vram_total_mb=0,
        vram_used_mb=0,
        active_profile="cpu" if requested == "auto" else requested,
        device="cpu",
        dtype_str="float32",
        has_sm120=False,
    )
