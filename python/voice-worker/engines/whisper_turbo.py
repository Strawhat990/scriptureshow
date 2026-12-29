"""English / Tanglish Specialist: Whisper Large-v3-Turbo via PyTorch cu128 (Blackwell sm_120 native!)."""
from __future__ import annotations
import os
import numpy as np

from engines.model_paths import resolve_model_path

DEFAULT_BIBLE_PROMPT = (
    "Genesis, Exodus, Psalms, Proverbs, Isaiah, Jeremiah, Ezekiel, Daniel, "
    "Matthew, Mark, Luke, John, Acts, Romans, 1 Corinthians, 2 Corinthians, "
    "Galatians, Ephesians, Philippians, Colossians, 1 Thessalonians, 2 Thessalonians, "
    "1 Timothy, 2 Timothy, Titus, Hebrews, James, 1 Peter, 2 Peter, Jude, Revelation, chapter, verse."
)


class WhisperTurboEngine:
    def __init__(self, model_id: str, device: str, dtype_str: str, cache_dir: str | None = None):
        import torch
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

        self.device = device
        self.dtype = getattr(torch, dtype_str, torch.float32)
        path_or_id, is_local = resolve_model_path(model_id, cache_dir or "")
        kw = {"local_files_only": True} if is_local else {"cache_dir": cache_dir}
        self.processor = AutoProcessor.from_pretrained(path_or_id, **kw)
        self.model = AutoModelForSpeechSeq2Seq.from_pretrained(
            path_or_id,
            dtype=self.dtype,
            low_cpu_mem_usage=True,
            attn_implementation="sdpa" if device.startswith("cuda") else "eager",
            **kw,
        ).to(device)
        self.model.eval()
        self.prompt_text = DEFAULT_BIBLE_PROMPT

    def set_custom_keyterms(self, terms: list[str]) -> None:
        extra = ", ".join(t.strip() for t in terms if t.strip())
        self.prompt_text = f"{DEFAULT_BIBLE_PROMPT} {extra}".strip()

    def transcribe(self, audio_f32: np.ndarray, language: str | None = "en", use_prompt: bool = True) -> tuple[str, float]:
        import torch
        inputs = self.processor(audio_f32, sampling_rate=16000, return_tensors="pt")
        feats = inputs.input_features.to(self.device, dtype=self.dtype)
        gen_kwargs = {"max_new_tokens": 64, "task": "transcribe"}
        if language:
            gen_kwargs["language"] = language
        if use_prompt and len(audio_f32) >= 24000:
            try:
                prompt_ids = self.processor.get_prompt_ids(self.prompt_text[:200], return_tensors="pt").to(self.device)
                gen_kwargs["prompt_ids"] = prompt_ids
            except Exception:
                pass
        with torch.no_grad():
            ids = self.model.generate(feats, **gen_kwargs)
        text = self.processor.batch_decode(ids, skip_special_tokens=True, clean_up_tokenization_spaces=False)[0].strip()
        return text, 0.90 if text else 0.0
