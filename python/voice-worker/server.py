"""ScriptureShow Local Offline Voice-to-Verse GPU Server (WebSocket).
- Binds WS immediately and reports loading/ready/telemetry/error envelopes cleanly
- Decouples WS audio ingestion from ASR inference so continuous speech never stalls
- Per-session StreamingVad reset + per-engine try/except isolation
"""
from __future__ import annotations
import argparse
import asyncio
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import websockets
from engines.hardware import detect_hardware
from vad import StreamingVad

MODELS_DIR = os.environ.get(
    "SCRIPTURESHOW_MODELS_DIR",
    str(Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "ScriptureShow" / "models"),
)


def load_engines(profile: str, device: str, dtype_str: str, consensus: bool):
    os.makedirs(MODELS_DIR, exist_ok=True)
    engines: dict[str, object] = {}
    if profile == "ultra-rtx5080":
        from engines.whisper_turbo import WhisperTurboEngine
        from engines.tamil_qwen3 import TamilQwen3Engine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)
        engines["tamil"] = TamilQwen3Engine("lemuralabs/tamil-asr-qwen3", device, dtype_str, MODELS_DIR)
        if consensus:
            try:
                from engines.indic_conformer import IndicConformerEngine
                engines["conformer"] = IndicConformerEngine("ai4bharat/indic-conformer-600m-multilingual", device, MODELS_DIR)
            except Exception as e:
                print(f"[voice-worker] Optional IndicConformer skipped: {e}", flush=True)
    elif profile == "fast-dual":
        from engines.whisper_turbo import WhisperTurboEngine
        from engines.indic_conformer import IndicConformerEngine
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)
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


def get_vram_used_mb() -> int:
    try:
        import torch
        return int(torch.cuda.memory_allocated(0) / (1024 * 1024)) if torch.cuda.is_available() else 0
    except Exception:
        return 0


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=45885)
    ap.add_argument("--profile", default="auto")
    ap.add_argument("--lang", default="auto")
    ap.add_argument("--consensus", action="store_true")
    args = ap.parse_args()

    hw = detect_hardware(args.profile)
    print(f"[voice-worker] GPU={hw.gpu_name} cc={hw.compute_cap} vram={hw.vram_total_mb}MB profile={hw.active_profile}", flush=True)

    engines: dict[str, object] = {}
    engines_ready = asyncio.Event()
    load_error: dict[str, str | None] = {"msg": None}
    executor = ThreadPoolExecutor(max_workers=3)

    def _load_sync():
        try:
            loaded = load_engines(hw.active_profile, hw.device, hw.dtype_str, args.consensus)
            engines.update(loaded)
        except Exception as e:
            load_error["msg"] = str(e)
            print(f"[voice-worker] Model load failed: {e}", flush=True)
        finally:
            engines_ready.set()

    def run_asr(audio, is_final: bool, lang_mode: str) -> dict:
        t0 = time.perf_counter()
        text_en = text_ta = text_extra = ""
        conf_en = conf_ta = conf_extra = 0.0
        errors: list[str] = []

        futs = {}
        if "whisper" in engines and lang_mode in ("auto", "en"):
            futs["whisper"] = executor.submit(
                engines["whisper"].transcribe,
                audio,
                "en" if lang_mode == "en" else None,
                is_final,
            )
        if "tamil" in engines and lang_mode in ("auto", "ta"):
            beams = 3 if is_final else 1
            futs["tamil"] = executor.submit(engines["tamil"].transcribe, audio, beams)
        if "conformer" in engines and lang_mode in ("auto", "ta"):
            futs["conformer"] = executor.submit(engines["conformer"].transcribe, audio, "ta", "rnnt")

        if "whisper" in futs:
            try:
                text_en, conf_en = futs["whisper"].result()
            except Exception as e:
                errors.append(f"whisper: {e}")
        if "tamil" in futs:
            try:
                text_ta, conf_ta = futs["tamil"].result()
            except Exception as e:
                errors.append(f"tamil: {e}")
        if "conformer" in futs:
            try:
                text_extra, conf_extra = futs["conformer"].result()
                if not text_ta:
                    text_ta, conf_ta = text_extra, conf_extra
                    text_extra = ""
            except Exception as e:
                errors.append(f"conformer: {e}")

        asr_ms = round((time.perf_counter() - t0) * 1000, 1)
        payload = {
            "type": "transcript",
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

    async def handler(ws):
        vad = StreamingVad()
        state = {"listening": False, "lang": args.lang}
        final_queue: asyncio.Queue = asyncio.Queue(maxsize=16)
        latest_partial = {"audio": None}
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

        await send_json({
            "type": "ready",
            "gpuName": hw.gpu_name,
            "computeCap": hw.compute_cap,
            "vramTotalMb": hw.vram_total_mb,
            "vramUsedMb": get_vram_used_mb(),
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
                    res = await loop.run_in_executor(None, run_asr, audio, True, state["lang"])
                    await send_json(res)
                    if res.get("engineErrors"):
                        await send_json({"type": "error", "message": "; ".join(res["engineErrors"])})
                if latest_partial["audio"] is not None:
                    audio = latest_partial["audio"]
                    latest_partial["audio"] = None
                    res = await loop.run_in_executor(None, run_asr, audio, False, state["lang"])
                    await send_json(res)

        async def telemetry_loop():
            while True:
                await asyncio.sleep(3.0)
                await send_json({"type": "telemetry", "vramUsedMb": get_vram_used_mb()})

        asr_task = asyncio.create_task(asr_loop())
        tel_task = asyncio.create_task(telemetry_loop())
        try:
            async for msg in ws:
                if isinstance(msg, str):
                    try:
                        data = json.loads(msg)
                    except Exception:
                        continue
                    if data.get("type") == "listen":
                        state["listening"] = bool(data.get("active"))
                        if not state["listening"]:
                            vad.reset()
                            latest_partial["audio"] = None
                    elif data.get("type") == "config":
                        state["lang"] = data.get("languageMode", "auto")
                        if "whisper" in engines and isinstance(data.get("customKeyterms"), list):
                            engines["whisper"].set_custom_keyterms(data["customKeyterms"])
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
    async with websockets.serve(handler, "127.0.0.1", args.port, max_size=8 * 1024 * 1024):
        loop = asyncio.get_running_loop()
        loop.run_in_executor(None, _load_sync)
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
