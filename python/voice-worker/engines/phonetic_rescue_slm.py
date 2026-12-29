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
    "1:Genesis/ஆதியாகமம் 2:Exodus/யாத்திராகமம் 3:Leviticus/லேவியராகமம் 4:Numbers/எண்ணாகமம் "
    "5:Deuteronomy/உபாகமம் 6:Joshua/யோசுவா 7:Judges/நியாயாதிபதிகள் 8:Ruth/ரூத் "
    "9:1 Samuel/1 சாமுவேல் 10:2 Samuel/2 சாமுவேல் 11:1 Kings/1 இராஜாக்கள் 12:2 Kings/2 இராஜாக்கள் "
    "13:1 Chronicles/1 நாளாகமம் 14:2 Chronicles/2 நாளாகமம் 15:Ezra/எஸ்றா 16:Nehemiah/நெகேமியா "
    "17:Esther/எஸ்தர் 18:Job/யோபு 19:Psalms/சங்கீதம் 20:Proverbs/நீதிமொழிகள் "
    "21:Ecclesiastes/பிரசங்கி 22:Song/உன்னதப்பாட்டு 23:Isaiah/ஏசாயா 24:Jeremiah/எரேமியா "
    "25:Lamentations/புலம்பல் 26:Ezekiel/எசேக்கியேல் 27:Daniel/தானியேல் 28:Hosea/ஓசியா "
    "29:Joel/யோவேல் 30:Amos/ஆமோஸ் 31:Obadiah/ஒபதியா 32:Jonah/யோனா 33:Micah/மீகா "
    "34:Nahum/நாகூம் 35:Habakkuk/ஆபகூக் 36:Zephaniah/செப்பனியா 37:Haggai/ஆகாய் "
    "38:Zechariah/சகரியா 39:Malachi/மல்கியா 40:Matthew/மத்தேயு 41:Mark/மாற்கு 42:Luke/லூக்கா "
    "43:John/யோவான் 44:Acts/அப்போஸ்தலர் 45:Romans/ரோமர் 46:1 Corinthians/1 கொரிந்தியர் "
    "47:2 Corinthians/2 கொரிந்தியர் 48:Galatians/கலாத்தியர் 49:Ephesians/எபேசியர் "
    "50:Philippians/பிலிப்பியர் 51:Colossians/கொலோசெயர் 52:1 Thess/1 தெசலோனிக்கேயர் "
    "53:2 Thess/2 தெசலோனிக்கேயர் 54:1 Timothy/1 தீமோத்தேயு 55:2 Timothy/2 தீமோத்தேயு "
    "56:Titus/தீத்து 57:Philemon/பிலேமோன் 58:Hebrews/எபிரெயர் 59:James/யாக்கோபு "
    "60:1 Peter/1 பேதுரு 61:2 Peter/2 பேதுரு 62:1 John/1 யோவான் 63:2 John/2 யோவான் "
    "64:3 John/3 யோவான் 65:Jude/யூதா 66:Revelation/வெளிப்படுத்தின விசேஷம்"
)

SYSTEM_PROMPT = (
    "You extract a Bible scripture reference from noisy/mispronounced Tamil, Tanglish, or English ASR transcripts. "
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
