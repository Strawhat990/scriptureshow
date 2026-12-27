"""Tamil SOTA Specialist: lemuralabs/tamil-asr-qwen3 (1.7B, 25.27% WER / 7.95% CER on FLEURS-TA)."""
from __future__ import annotations
import numpy as np


class TamilQwen3Engine:
    def __init__(self, model_id: str = "lemuralabs/tamil-asr-qwen3", device: str = "cuda:0", dtype_str: str = "bfloat16", cache_dir: str | None = None):
        import torch
        from transformers import AutoModelForMultimodalLM, AutoProcessor

        self.device = device
        self.dtype = getattr(torch, dtype_str, torch.bfloat16)
        self.processor = AutoProcessor.from_pretrained(model_id, cache_dir=cache_dir)
        self.model = AutoModelForMultimodalLM.from_pretrained(
            model_id,
            dtype=self.dtype,
            low_cpu_mem_usage=True,
            cache_dir=cache_dir,
        ).to(device)
        self.model.eval()

    def transcribe(self, audio_f32: np.ndarray, num_beams: int = 1) -> tuple[str, float]:
        import torch
        messages = [{"role": "user", "content": [{"type": "audio", "audio": audio_f32}]}]
        prompt = self.processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        raw_inputs = self.processor(
            text=prompt,
            audios=[audio_f32],
            return_tensors="pt",
            sampling_rate=16000,
        )
        # Cast floating audio tensors safely to model dtype while keeping token IDs integer
        inputs = {
            k: (v.to(self.device, dtype=self.dtype) if v.is_floating_point() else v.to(self.device))
            for k, v in raw_inputs.items()
        }
        with torch.no_grad():
            out_ids = self.model.generate(**inputs, max_new_tokens=96, num_beams=num_beams)
        gen = [o[len(inp):] for inp, o in zip(inputs["input_ids"], out_ids)]
        text = self.processor.batch_decode(gen, skip_special_tokens=True)[0].strip()
        return text, 0.92 if text else 0.0
