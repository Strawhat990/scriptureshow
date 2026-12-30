"""Local Mispronunciation Rescue SLM: Qwen/Qwen3-1.7B in 4-bit NF4 (~1.6 GB VRAM on RTX 5080).
Automatically falls back to Qwen/Qwen3-0.6B in bfloat16 (~1.2 GB VRAM) if bitsandbytes NF4
is unavailable on the host PC, keeping total VRAM strictly under 70%.
Only invoked on final utterances when deterministic + phonetic parsing + slot fusion miss.
"""
from __future__ import annotations
import json
import re

from engines.model_paths import has_local_model, resolve_model_path

BOOK_LIST_PROMPT = (
    "1:Genesis 2:Exodus 3:Leviticus 4:Numbers "
    "5:Deuteronomy 6:Joshua 7:Judges 8:Ruth "
    "9:1 Samuel 10:2 Samuel 11:1 Kings 12:2 Kings "
    "13:1 Chronicles 14:2 Chronicles 15:Ezra 16:Nehemiah "
    "17:Esther 18:Job 19:Psalms 20:Proverbs "
    "21:Ecclesiastes 22:Song of Solomon 23:Isaiah 24:Jeremiah "
    "25:Lamentations 26:Ezekiel 27:Daniel 28:Hosea "
    "29:Joel 30:Amos 31:Obadiah 32:Jonah 33:Micah "
    "34:Nahum 35:Habakkuk 36:Zephaniah 37:Haggai "
    "38:Zechariah 39:Malachi 40:Matthew 41:Mark 42:Luke "
    "43:John 44:Acts 45:Romans 46:1 Corinthians "
    "47:2 Corinthians 48:Galatians 49:Ephesians "
    "50:Philippians 51:Colossians 52:1 Thessalonians "
    "53:2 Thessalonians 54:1 Timothy 55:2 Timothy "
    "56:Titus 57:Philemon 58:Hebrews 59:James "
    "60:1 Peter 61:2 Peter 62:1 John 63:2 John "
    "64:3 John 65:Jude 66:Revelation"
)

SYSTEM_PROMPT = (
    "You extract a Bible scripture reference from noisy or mispronounced English ASR transcripts. "
    "Books:\n" + BOOK_LIST_PROMPT + "\n"
    'Reply ONLY with strict JSON: {"book":1-66,"chapter":int,"verse":int,"endVerse":int|null,"confidence":0-1} '
    'or {"none":true} if no reference is spoken. Never explain.'
)


class PhoneticRescueSlm:
    def __init__(self, primary_id: str = "Qwen/Qwen3-1.7B", fallback_id: str = "Qwen/Qwen3-0.6B", device: str = "cuda:0", cache_dir: str | None = None):
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.device = device
        self.model_id = primary_id
        self.quant_mode = "4bit-nf4"
        models_dir = cache_dir or ""

        # Try 4-bit NF4 Qwen3-1.7B first (only ~1.6 GB VRAM on Blackwell sm_120!)
        use_4bit = False
        if device.startswith("cuda") and has_local_model(primary_id, models_dir):
            try:
                import bitsandbytes as bnb  # noqa: F401
                from transformers import BitsAndBytesConfig
                bnb_cfg = BitsAndBytesConfig(
                    load_in_4bit=True,
                    bnb_4bit_quant_type="nf4",
                    bnb_4bit_compute_dtype=torch.bfloat16,
                    bnb_4bit_use_double_quant=True,
                )
                path_or_id, is_local = resolve_model_path(primary_id, models_dir)
                self.tokenizer = AutoTokenizer.from_pretrained(path_or_id, local_files_only=is_local)
                try:
                    self.model = AutoModelForCausalLM.from_pretrained(
                        path_or_id,
                        quantization_config=bnb_cfg,
                        device_map={"": 0},
                        low_cpu_mem_usage=True,
                        use_kernels=False,
                        local_files_only=is_local,
                    )
                except TypeError:
                    self.model = AutoModelForCausalLM.from_pretrained(
                        path_or_id,
                        quantization_config=bnb_cfg,
                        device_map={"": 0},
                        low_cpu_mem_usage=True,
                        local_files_only=is_local,
                    )
                self.model.eval()
                use_4bit = True
                print(f"[rescue-slm] Loaded {primary_id} (4-bit NF4)", flush=True)
            except Exception as e:
                print(f"[rescue-slm] 4-bit {primary_id} unavailable ({e}); trying fallback {fallback_id} bf16...", flush=True)

        if not use_4bit:
            if not has_local_model(fallback_id, models_dir):
                raise RuntimeError(f"No rescue SLM weights found locally ({primary_id} or {fallback_id}).")
            path_or_id, is_local = resolve_model_path(fallback_id, models_dir)
            self.model_id = fallback_id
            self.quant_mode = "bfloat16"
            self.tokenizer = AutoTokenizer.from_pretrained(path_or_id, local_files_only=is_local)
            try:
                self.model = AutoModelForCausalLM.from_pretrained(
                    path_or_id,
                    dtype=torch.bfloat16,
                    low_cpu_mem_usage=True,
                    use_kernels=False,
                    local_files_only=is_local,
                ).to(device)
            except TypeError:
                self.model = AutoModelForCausalLM.from_pretrained(
                    path_or_id,
                    dtype=torch.bfloat16,
                    low_cpu_mem_usage=True,
                    local_files_only=is_local,
                ).to(device)
            self.model.eval()
            print(f"[rescue-slm] Loaded {fallback_id} (bfloat16)", flush=True)

    def rescue(self, transcripts: list[str]) -> dict | None:
        import torch
        joined = "\n".join(f"- {t.strip()}" for t in transcripts if t and t.strip())
        if not joined:
            return None

        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"ASR transcripts:\n{joined}\nExtract JSON:"},
        ]
        try:
            prompt = self.tokenizer.apply_chat_template(
                messages,
                tokenize=False,
                add_generation_prompt=True,
                enable_thinking=False,
            )
        except TypeError:
            prompt = self.tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)

        inputs = self.tokenizer(prompt, return_tensors="pt").to(self.device)
        with torch.no_grad():
            out_ids = self.model.generate(
                **inputs,
                max_new_tokens=48,
                do_sample=False,
                pad_token_id=self.tokenizer.eos_token_id,
            )
        gen = out_ids[0, inputs["input_ids"].shape[1]:]
        text = self.tokenizer.decode(gen, skip_special_tokens=True).strip()
        m = re.search(r"\{[^{}]*\}", text)
        if not m:
            return None
        try:
            data = json.loads(m.group(0))
        except Exception:
            return None
        if data.get("none"):
            return None
        if all(isinstance(data.get(k), int) for k in ("book", "chapter", "verse")):
            return {
                "book": data["book"],
                "chapter": data["chapter"],
                "verse": data["verse"],
                "endVerse": data.get("endVerse") if isinstance(data.get("endVerse"), int) else None,
                "confidence": float(data.get("confidence", 0.78)),
            }
        return None
