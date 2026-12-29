"""Primary Tamil + Tanglish + Indian-English Specialist: bodhan-ai/indic-transcribe-core
(1.2B FastConformer + Transformer, 9.0 OI-WER on Voice of India Tamil — free offline weights).
"""
from __future__ import annotations
import os
import sys
import tempfile
import numpy as np
import soundfile as sf

from engines.model_paths import resolve_model_path


class IndicTranscribeEngine:
    def __init__(self, model_id: str = "bodhan-ai/indic-transcribe-core", device: str = "cuda:0", dtype_str: str = "bfloat16", cache_dir: str | None = None):
        import torch
        self.device = device
        self.dtype = getattr(torch, dtype_str, torch.bfloat16)
        self.mode = "custom"
        self._tmp_wav = os.path.join(tempfile.gettempdir(), f"scriptureshow_indic_{os.getpid()}.wav")

        path_or_id, is_local = resolve_model_path(model_id, cache_dir or "")
        if not is_local:
            from huggingface_hub import snapshot_download
            target = os.path.join(cache_dir, model_id.replace("/", "__")) if cache_dir else None
            path_or_id = snapshot_download(repo_id=model_id, local_dir=target)

        # Prefer the repository's native IndicTranscribe wrapper if bundled in the snapshot
        try:
            if path_or_id not in sys.path:
                sys.path.insert(0, path_or_id)
            from indic_transcribe import IndicTranscribe  # type: ignore
            self.model = IndicTranscribe.from_pretrained(path_or_id)
            if hasattr(self.model, "to"):
                try:
                    self.model = self.model.to(device=self.device, dtype=self.dtype)
                except Exception:
                    try:
                        self.model = self.model.to(self.device)
                    except Exception:
                        pass
            if hasattr(self.model, "eval"):
                self.model.eval()
            self.mode = "custom"
            return
        except Exception as custom_err:
            print(f"[indic-transcribe] Native wrapper unavailable ({custom_err}); trying HF pipeline...", flush=True)

        # Fallback: standard HF transformers ASR pipeline (local_files_only when present)
        from transformers import pipeline
        dev_idx = 0 if device.startswith("cuda") else -1
        self.model = pipeline(
            "automatic-speech-recognition",
            model=path_or_id,
            torch_dtype=self.dtype,
            device=dev_idx,
            trust_remote_code=True,
            model_kwargs={"local_files_only": True} if is_local else {},
        )
        self.mode = "pipeline"

    def transcribe(self, audio_f32: np.ndarray, lang: str | None = "ta") -> tuple[str, float]:
        import torch
        if self.mode == "pipeline":
            gen_kwargs = {"language": lang} if lang else {}
            with torch.no_grad():
                out = self.model({"array": audio_f32, "sampling_rate": 16000}, generate_kwargs=gen_kwargs)
            clean = str(out.get("text", "") if isinstance(out, dict) else out).strip()
            return clean, 0.94 if clean else 0.0

        # Reusable single temp wav avoids disk churn while matching path-based wrapper API
        sf.write(self._tmp_wav, audio_f32, 16000, subtype="PCM_16")
        with torch.no_grad():
            if lang:
                out = self.model(self._tmp_wav, lang=lang)
            else:
                out = self.model(self._tmp_wav)
        if isinstance(out, dict):
            out = out.get("text", "")
        elif isinstance(out, (list, tuple)):
            out = out[0] if out else ""
        clean = str(out or "").strip()
        return clean, 0.94 if clean else 0.0
