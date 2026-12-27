"""Ultra-fast Tamil Specialist / Consensus Voter: ai4bharat/indic-conformer-600m-multilingual (25.49% WER on FLEURS-TA)."""
from __future__ import annotations
import numpy as np


class IndicConformerEngine:
    def __init__(self, model_id: str = "ai4bharat/indic-conformer-600m-multilingual", device: str = "cuda:0", cache_dir: str | None = None):
        from transformers import AutoModel
        self.device = device
        self.model = AutoModel.from_pretrained(model_id, trust_remote_code=True, cache_dir=cache_dir).to(device)
        self.model.eval()

    def transcribe(self, audio_f32: np.ndarray, lang: str = "ta", decoder: str = "rnnt") -> tuple[str, float]:
        import torch
        wav = torch.from_numpy(audio_f32).unsqueeze(0).to(self.device)
        with torch.no_grad():
            text = self.model(wav, lang, decoder)
        if isinstance(text, (list, tuple)):
            text = text[0]
        clean = str(text or "").strip()
        return clean, 0.89 if clean else 0.0
