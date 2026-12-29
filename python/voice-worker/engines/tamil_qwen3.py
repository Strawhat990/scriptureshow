"""Tamil SOTA Specialist: lemuralabs/tamil-asr-qwen3 (1.7B, 25.27% WER / 7.95% CER on FLEURS-TA).
Includes verified thinker.* -> model.* weight remapping for transformers 5.x (loads 707/707 tensors + tied lm_head).
"""
from __future__ import annotations
import os
import numpy as np

from engines.model_paths import resolve_model_path


def _remap_thinker_key(k: str) -> str:
    if k.startswith("thinker.audio_tower.proj1."):
        return k.replace("thinker.audio_tower.proj1.", "model.multi_modal_projector.linear_1.", 1)
    if k.startswith("thinker.audio_tower.proj2."):
        return k.replace("thinker.audio_tower.proj2.", "model.multi_modal_projector.linear_2.", 1)
    if k.startswith("thinker.audio_tower."):
        return k.replace("thinker.audio_tower.", "model.audio_tower.", 1)
    if k.startswith("thinker.model."):
        return k.replace("thinker.model.", "model.language_model.", 1)
    if k.startswith("thinker.lm_head."):
        return k.replace("thinker.lm_head.", "lm_head.", 1)
    return k


def _needs_thinker_remap(model_dir: str) -> bool:
    st_path = os.path.join(model_dir, "model.safetensors")
    if not os.path.isfile(st_path):
        return False
    try:
        from safetensors import safe_open
        with safe_open(st_path, framework="pt") as f:
            keys = list(f.keys())
        return any(k.startswith("thinker.") for k in keys)
    except Exception:
        return False


class TamilQwen3Engine:
    def __init__(self, model_id: str = "lemuralabs/tamil-asr-qwen3", device: str = "cuda:0", dtype_str: str = "bfloat16", cache_dir: str | None = None):
        import torch
        from transformers import AutoConfig, AutoModelForMultimodalLM, AutoProcessor

        self.device = device
        self.dtype = getattr(torch, dtype_str, torch.bfloat16)
        path_or_id, is_local = resolve_model_path(model_id, cache_dir or "")
        kw = {"local_files_only": True} if is_local else {"cache_dir": cache_dir}
        self.processor = AutoProcessor.from_pretrained(path_or_id, **kw)

        if is_local and _needs_thinker_remap(path_or_id):
            import json
            from safetensors import safe_open
            from transformers import Qwen3ASRConfig, Qwen3ASRForConditionalGeneration

            with open(os.path.join(path_or_id, "config.json"), encoding="utf-8") as cf:
                raw_cfg = json.load(cf)
            if isinstance(raw_cfg.get("thinker_config"), dict):
                tc = raw_cfg["thinker_config"]
                cfg_kwargs = {
                    k: v for k, v in raw_cfg.items()
                    if k not in ("thinker_config", "architectures", "transformers_version")
                }
                if isinstance(tc.get("audio_config"), dict):
                    ac = dict(tc["audio_config"])
                    if ac.get("model_type") == "qwen3_asr_audio_encoder":
                        ac["model_type"] = "qwen3_asr_encoder"
                    cfg_kwargs["audio_config"] = ac
                if isinstance(tc.get("text_config"), dict):
                    txc = dict(tc["text_config"])
                    if txc.get("model_type") == "qwen3_asr_text":
                        txc["model_type"] = "qwen3"
                    cfg_kwargs["text_config"] = txc
                for tk in ("audio_token_id", "audio_start_token_id", "audio_end_token_id", "initializer_range"):
                    if tk in tc and tk not in cfg_kwargs:
                        cfg_kwargs[tk] = tc[tk]
                cfg = Qwen3ASRConfig(**cfg_kwargs)
            else:
                cfg = AutoConfig.from_pretrained(path_or_id, local_files_only=True)
            prev_dtype = torch.get_default_dtype()
            torch.set_default_dtype(self.dtype)
            try:
                with torch.device(device):
                    model = Qwen3ASRForConditionalGeneration(cfg)
            finally:
                torch.set_default_dtype(prev_dtype)
            st_path = os.path.join(path_or_id, "model.safetensors")
            remapped: dict[str, torch.Tensor] = {}
            with safe_open(st_path, framework="pt", device=device) as f:
                for k in f.keys():
                    t = f.get_tensor(k)
                    remapped[_remap_thinker_key(k)] = t.to(dtype=self.dtype) if t.is_floating_point() else t
            missing, unexpected = model.load_state_dict(remapped, strict=False, assign=True)
            model.tie_weights()
            real_missing = [k for k in missing if k != "lm_head.weight"]
            if real_missing or unexpected:
                print(f"[tamil-qwen3] Remap warning: missing={real_missing[:5]} unexpected={unexpected[:5]}", flush=True)
            else:
                print(f"[tamil-qwen3] Verified full checkpoint load: {len(remapped)} tensors + tied lm_head (0 missing)", flush=True)
            self.model = model
        else:
            try:
                self.model = AutoModelForMultimodalLM.from_pretrained(
                    path_or_id,
                    dtype=self.dtype,
                    low_cpu_mem_usage=True,
                    use_kernels=False,
                    **kw,
                ).to(device)
            except TypeError:
                self.model = AutoModelForMultimodalLM.from_pretrained(
                    path_or_id,
                    dtype=self.dtype,
                    low_cpu_mem_usage=True,
                    **kw,
                ).to(device)
        self.model.eval()

    def transcribe(self, audio_f32: np.ndarray, num_beams: int = 1) -> tuple[str, float]:
        import torch
        messages = [{"role": "user", "content": [{"type": "audio", "audio": audio_f32}]}]
        prompt = self.processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        try:
            raw_inputs = self.processor(
                text=prompt,
                audio=[audio_f32],
                return_tensors="pt",
                sampling_rate=16000,
            )
        except TypeError:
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
        # Qwen3ASREncoder requires input_features last dim to be a multiple of n_window * 2 (100)
        if "input_features" in inputs:
            import torch.nn.functional as F
            chunk = getattr(getattr(self.model.config, "audio_config", None), "n_window", 50) * 2
            cur_len = inputs["input_features"].shape[-1]
            rem = cur_len % chunk
            if rem != 0:
                pad_len = chunk - rem
                inputs["input_features"] = F.pad(inputs["input_features"], (0, pad_len))
                if "input_features_mask" in inputs:
                    inputs["input_features_mask"] = F.pad(inputs["input_features_mask"], (0, pad_len), value=0)
        with torch.no_grad():
            out_ids = self.model.generate(**inputs, max_new_tokens=96, num_beams=num_beams)
        gen = [o[len(inp):] for inp, o in zip(inputs["input_ids"], out_ids)]
        text = self.processor.batch_decode(gen, skip_special_tokens=True)[0].strip()
        return text, 0.92 if text else 0.0
