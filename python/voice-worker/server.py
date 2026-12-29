"""ScriptureShow Local Offline Voice-to-Verse GPU Server (WebSocket).
- Strict <= 70% GPU VRAM & compute ceiling via GpuGuard (68% allocator cap + serialized CUDA lock)
- Tiered cascade: fast single-engine partials -> Pass 1 finals -> on-demand Qwen3 TA voter -> 4-bit SLM rescue
- 100% offline flat-folder loading (<MODELS_DIR>/<org>__<repo>, local_files_only=True)
"""
from __future__ import annotations
import argparse
import asyncio
import json
import os
import time
import uuid
from pathlib import Path

import websockets
from engines.gpu_guard import GpuGuard, apply_vram_cap
from engines.hardware import detect_hardware
from engines.model_paths import has_local_model
from vad import StreamingVad

MODELS_DIR = os.environ.get(
    "SCRIPTURESHOW_MODELS_DIR",
    str(Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "ScriptureShow" / "models"),
)


def load_engines(profile: str, device: str, dtype_str: str, consensus: bool, allow_rescue_slm: bool):
    os.makedirs(MODELS_DIR, exist_ok=True)
    engines: dict[str, object] = {}

    if profile == "rtx5080-best":
        # Tier 1: Primary Tamil + Tanglish + Indian-English (FastConformer + Transformer, ~2.9 GB VRAM)
        if has_local_model("bodhan-ai/indic-transcribe-core", MODELS_DIR):
            try:
                from engines.indic_transcribe import IndicTranscribeEngine
                engines["indic"] = IndicTranscribeEngine("bodhan-ai/indic-transcribe-core", device, dtype_str, MODELS_DIR)
            except Exception as e:
                print(f"[voice-worker] Indic-Transcribe-Core load skipped: {e}", flush=True)
        # Tier 2: Generative Tamil ASR Voter (~3.9 GB VRAM)
        from engines.tamil_qwen3 import TamilQwen3Engine
        engines["tamil"] = TamilQwen3Engine("lemuralabs/tamil-asr-qwen3", device, dtype_str, MODELS_DIR)
        # Tier 1b: English & Digits Specialist (~1.5 GB VRAM)
        from engines.whisper_turbo import WhisperTurboEngine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)
        # Tier 3: Optional 4-bit Qwen3-1.7B Mispronunciation Rescue (~1.6 GB VRAM, fallback Qwen3-0.6B bf16)
        if allow_rescue_slm and (has_local_model("Qwen/Qwen3-1.7B", MODELS_DIR) or has_local_model("Qwen/Qwen3-0.6B", MODELS_DIR)):
            try:
                from engines.phonetic_rescue_slm import PhoneticRescueSlm
                engines["slm"] = PhoneticRescueSlm("Qwen/Qwen3-1.7B", "Qwen/Qwen3-0.6B", device, MODELS_DIR)
            except Exception as e:
                print(f"[voice-worker] Optional rescue SLM skipped: {e}", flush=True)

    elif profile == "ultra-rtx5080":
        from engines.whisper_turbo import WhisperTurboEngine
        from engines.tamil_qwen3 import TamilQwen3Engine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)
        engines["tamil"] = TamilQwen3Engine("lemuralabs/tamil-asr-qwen3", device, dtype_str, MODELS_DIR)
        if allow_rescue_slm and (has_local_model("Qwen/Qwen3-1.7B", MODELS_DIR) or has_local_model("Qwen/Qwen3-0.6B", MODELS_DIR)):
            try:
                from engines.phonetic_rescue_slm import PhoneticRescueSlm
                engines["slm"] = PhoneticRescueSlm("Qwen/Qwen3-1.7B", "Qwen/Qwen3-0.6B", device, MODELS_DIR)
            except Exception as e:
                print(f"[voice-worker] Optional rescue SLM skipped: {e}", flush=True)
        if consensus and has_local_model("ai4bharat/indic-conformer-600m-multilingual", MODELS_DIR):
            try:
                from engines.indic_conformer import IndicConformerEngine
                engines["conformer"] = IndicConformerEngine("ai4bharat/indic-conformer-600m-multilingual", device, MODELS_DIR)
            except Exception as e:
                print(f"[voice-worker] Optional IndicConformer skipped: {e}", flush=True)

    elif profile == "fast-dual":
        from engines.whisper_turbo import WhisperTurboEngine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)
        if has_local_model("bodhan-ai/indic-transcribe-core", MODELS_DIR):
            from engines.indic_transcribe import IndicTranscribeEngine
            engines["indic"] = IndicTranscribeEngine("bodhan-ai/indic-transcribe-core", device, dtype_str, MODELS_DIR)
        else:
            from engines.indic_conformer import IndicConformerEngine
            engines["conformer"] = IndicConformerEngine("ai4bharat/indic-conformer-600m-multilingual", device, MODELS_DIR)

    elif profile == "dev-4gb":
        from engines.whisper_turbo import WhisperTurboEngine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-small", device, dtype_str, MODELS_DIR)

    elif profile == "whisper-turbo":
        from engines.whisper_turbo import WhisperTurboEngine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)

    elif profile == "tamil-qwen3":
        from engines.tamil_qwen3 import TamilQwen3Engine
        engines["tamil"] = TamilQwen3Engine("lemuralabs/tamil-asr-qwen3", device, dtype_str, MODELS_DIR)

    elif profile == "indic-conformer":
        from engines.indic_conformer import IndicConformerEngine
        engines["conformer"] = IndicConformerEngine("ai4bharat/indic-conformer-600m-multilingual", device, MODELS_DIR)

    else:
        from engines.whisper_turbo import WhisperTurboEngine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-small", "cpu", "float32", MODELS_DIR)

    return engines


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=45885)
    ap.add_argument("--profile", default="auto")
    ap.add_argument("--lang", default="auto")
    ap.add_argument("--consensus", action="store_true")
    ap.add_argument("--no-rescue-slm", action="store_true")
    args = ap.parse_args()

    # Cap CUDA allocator at 68% of VRAM BEFORE any model touches the GPU
    apply_vram_cap(0.68)
    gpu_guard = GpuGuard(partial_util_cap=60, partial_vram_cap=63, escalate_util_cap=65, escalate_vram_cap=66)

    hw = detect_hardware(args.profile, MODELS_DIR)
    print(f"[voice-worker] GPU={hw.gpu_name} cc={hw.compute_cap} vram={hw.vram_total_mb}MB profile={hw.active_profile}", flush=True)

    engines: dict[str, object] = {}
    engines_ready = asyncio.Event()
    load_error: dict[str, str | None] = {"msg": None}

    def _load_sync():
        try:
            loaded = load_engines(hw.active_profile, hw.device, hw.dtype_str, args.consensus, not args.no_rescue_slm)
            engines.update(loaded)
        except Exception as e:
            load_error["msg"] = str(e)
            print(f"[voice-worker] Model load failed: {e}", flush=True)
        finally:
            engines_ready.set()

    def run_pass1(audio, is_final: bool, lang_mode: str, utterance_id: str) -> dict:
        """Serialized GPU Pass 1: single fast engine on partials, sequential Indic + Whisper on finals."""
        t0 = time.perf_counter()
        text_en = text_ta = text_extra = ""
        conf_en = conf_ta = conf_extra = 0.0
        ta_engine = ""
        errors: list[str] = []

        # Back off partial inference smoothly when system-wide GPU load nears 70%
        if not is_final and not gpu_guard.allow_partial():
            return {"type": "skip"}

        with gpu_guard.exec_lock:
            if not is_final:
                # Partial: run ONLY ONE fast engine (keeps SM utilization low and steady)
                if "indic" in engines and lang_mode in ("auto", "ta"):
                    try:
                        text_ta, conf_ta = engines["indic"].transcribe(audio, "ta" if lang_mode == "ta" else None)
                        ta_engine = "indic-transcribe"
                    except Exception as e:
                        errors.append(f"indic: {e}")
                elif "whisper" in engines and lang_mode in ("auto", "en"):
                    try:
                        text_en, conf_en = engines["whisper"].transcribe(audio, "en" if lang_mode == "en" else None, False)
                    except Exception as e:
                        errors.append(f"whisper: {e}")
                elif "tamil" in engines and lang_mode in ("auto", "ta"):
                    try:
                        text_ta, conf_ta = engines["tamil"].transcribe(audio, 1)
                        ta_engine = "tamil-qwen3"
                    except Exception as e:
                        errors.append(f"tamil: {e}")
            else:
                # Final Pass 1: run sequentially with a 15ms yield so display/OBS/NDI never starve
                if "indic" in engines and lang_mode in ("auto", "ta"):
                    try:
                        text_ta, conf_ta = engines["indic"].transcribe(audio, "ta" if lang_mode == "ta" else None)
                        ta_engine = "indic-transcribe"
                    except Exception as e:
                        errors.append(f"indic: {e}")
                    time.sleep(0.015)
                elif "tamil" in engines and lang_mode in ("auto", "ta"):
                    try:
                        text_ta, conf_ta = engines["tamil"].transcribe(audio, 1)
                        ta_engine = "tamil-qwen3"
                    except Exception as e:
                        errors.append(f"tamil: {e}")
                    time.sleep(0.015)

                if "whisper" in engines and lang_mode in ("auto", "en"):
                    if "indic" not in engines or lang_mode == "en" or gpu_guard.allow_escalation():
                        try:
                            text_en, conf_en = engines["whisper"].transcribe(audio, "en" if lang_mode == "en" else None, True)
                        except Exception as e:
                            errors.append(f"whisper: {e}")

                if "conformer" in engines and lang_mode in ("auto", "ta") and not text_ta:
                    try:
                        text_extra, conf_extra = engines["conformer"].transcribe(audio, "ta", "rnnt")
                    except Exception as e:
                        errors.append(f"conformer: {e}")

        asr_ms = round((time.perf_counter() - t0) * 1000, 1)
        payload = {
            "type": "transcript",
            "pass": 1,
            "utteranceId": utterance_id,
            "taEngine": ta_engine,
            "textEn": text_en,
            "confEn": conf_en,
            "textTa": text_ta,
            "confTa": conf_ta,
            "textExtra": text_extra,
            "confExtra": conf_extra,
            "isFinal": is_final,
            "vadMs": 1,
            "asrMs": asr_ms,
        }
        if errors:
            payload["engineErrors"] = errors
        return payload

    def run_escalate_ta(audio, utterance_id: str) -> dict:
        """Pass 2 (on-demand only): generative Tamil-ASR-Qwen3 voter under GPU guardrail."""
        if "tamil" not in engines or not gpu_guard.allow_escalation():
            return {"type": "transcript", "pass": 2, "utteranceId": utterance_id, "isFinal": True, "textTaAlt": "", "confTaAlt": 0.0, "asrMs": 0}
        t0 = time.perf_counter()
        beams = 2 if gpu_guard.snapshot()["gpuUtilPct"] < 50 else 1
        text_alt = ""
        conf_alt = 0.0
        errors: list[str] = []
        with gpu_guard.exec_lock:
            try:
                text_alt, conf_alt = engines["tamil"].transcribe(audio, beams)
            except Exception as e:
                errors.append(f"tamil-escalate: {e}")
        payload = {
            "type": "transcript",
            "pass": 2,
            "utteranceId": utterance_id,
            "textTaAlt": text_alt,
            "confTaAlt": conf_alt,
            "isFinal": True,
            "asrMs": round((time.perf_counter() - t0) * 1000, 1),
        }
        if errors:
            payload["engineErrors"] = errors
        return payload

    def run_rescue_slm(utterance_id: str, transcripts: list[str]) -> dict:
        """Pass 3 (on-demand only): 4-bit Qwen3-1.7B mispronunciation rescue under GPU guardrail."""
        if "slm" not in engines or not gpu_guard.allow_escalation():
            return {"type": "slm_result", "utteranceId": utterance_id, "ref": None, "rawText": " | ".join(transcripts)}
        t0 = time.perf_counter()
        ref = None
        with gpu_guard.exec_lock:
            try:
                ref = engines["slm"].rescue(transcripts)
            except Exception as e:
                print(f"[rescue-slm] error: {e}", flush=True)
        return {
            "type": "slm_result",
            "utteranceId": utterance_id,
            "ref": ref,
            "rawText": " | ".join(transcripts),
            "asrMs": round((time.perf_counter() - t0) * 1000, 1),
        }

    async def handler(ws):
        vad = StreamingVad()
        state = {"listening": False, "lang": args.lang}
        final_queue: asyncio.Queue = asyncio.Queue(maxsize=12)
        latest_partial = {"audio": None}
        audio_cache: dict[str, object] = {}
        work_event = asyncio.Event()

        async def send_json(obj: dict) -> None:
            try:
                await ws.send(json.dumps(obj))
            except Exception:
                pass

        if not engines_ready.is_set():
            await send_json({"type": "loading", "activeProfile": hw.active_profile})
            await engines_ready.wait()

        if load_error["msg"]:
            await send_json({"type": "error", "message": f"Model load failed: {load_error['msg']}"})
            return

        snap = gpu_guard.snapshot()
        await send_json({
            "type": "ready",
            "gpuName": hw.gpu_name,
            "computeCap": hw.compute_cap,
            "vramTotalMb": snap["vramTotalMb"] or hw.vram_total_mb,
            "vramUsedMb": snap["vramUsedMb"],
            "vramPct": snap["vramPct"],
            "gpuUtilPct": snap["gpuUtilPct"],
            "gpuThrottled": snap["gpuThrottled"],
            "activeProfile": hw.active_profile,
            "engines": list(engines.keys()),
        })

        async def asr_loop():
            loop = asyncio.get_running_loop()
            while True:
                await work_event.wait()
                work_event.clear()
                while not final_queue.empty():
                    audio = final_queue.get_nowait()
                    uid = uuid.uuid4().hex[:10]
                    audio_cache.clear()
                    audio_cache[uid] = audio
                    res = await loop.run_in_executor(None, run_pass1, audio, True, state["lang"], uid)
                    await send_json(res)
                    if res.get("engineErrors"):
                        await send_json({"type": "error", "message": "; ".join(res["engineErrors"])})
                if latest_partial["audio"] is not None:
                    audio = latest_partial["audio"]
                    latest_partial["audio"] = None
                    res = await loop.run_in_executor(None, run_pass1, audio, False, state["lang"], "")
                    if res.get("type") != "skip":
                        await send_json(res)

        async def telemetry_loop():
            while True:
                await asyncio.sleep(2.0)
                snap_now = gpu_guard.snapshot()
                vad.set_partial_interval_s(1.25 if snap_now["gpuThrottled"] else 0.80)
                await send_json({"type": "telemetry", **snap_now})

        asr_task = asyncio.create_task(asr_loop())
        tel_task = asyncio.create_task(telemetry_loop())
        loop = asyncio.get_running_loop()
        try:
            async for msg in ws:
                if isinstance(msg, str):
                    try:
                        data = json.loads(msg)
                    except Exception:
                        continue
                    mtype = data.get("type")
                    if mtype == "listen":
                        state["listening"] = bool(data.get("active"))
                        if not state["listening"]:
                            vad.reset()
                            latest_partial["audio"] = None
                    elif mtype == "config":
                        state["lang"] = data.get("languageMode", "auto")
                        if "whisper" in engines and isinstance(data.get("customKeyterms"), list):
                            engines["whisper"].set_custom_keyterms(data["customKeyterms"])
                    elif mtype == "escalate_ta":
                        uid = str(data.get("utteranceId", ""))
                        aud = audio_cache.get(uid)
                        if aud is not None:
                            res = await loop.run_in_executor(None, run_escalate_ta, aud, uid)
                            await send_json(res)
                    elif mtype == "rescue_slm":
                        uid = str(data.get("utteranceId", ""))
                        cands = data.get("candidates") if isinstance(data.get("candidates"), list) else []
                        res = await loop.run_in_executor(None, run_rescue_slm, uid, [str(x) for x in cands])
                        await send_json(res)
                elif isinstance(msg, (bytes, bytearray)) and state["listening"]:
                    chunks = vad.push_pcm16(bytes(msg))
                    if not chunks:
                        continue
                    for audio, is_final in chunks:
                        if is_final:
                            if final_queue.full():
                                try:
                                    final_queue.get_nowait()
                                except Exception:
                                    pass
                            final_queue.put_nowait(audio)
                            latest_partial["audio"] = None
                        else:
                            latest_partial["audio"] = audio
                    work_event.set()
        finally:
            asr_task.cancel()
            tel_task.cancel()
            vad.reset()

    print(f"[voice-worker] Listening ws://127.0.0.1:{args.port}", flush=True)
    try:
        async with websockets.serve(handler, "127.0.0.1", args.port, max_size=8 * 1024 * 1024):
            loop = asyncio.get_running_loop()
            loop.run_in_executor(None, _load_sync)
            await asyncio.Future()
    finally:
        gpu_guard.stop()


if __name__ == "__main__":
    asyncio.run(main())
