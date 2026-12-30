"""ScriptureShow Local Offline English Voice-to-Verse GPU Server (WebSocket).
- Strict <= 70% GPU VRAM & compute ceiling via GpuGuard (68% allocator cap + serialized CUDA lock)
- English-only pipeline: Whisper Large-v3-Turbo (or Small on <=4GB/CPU) + optional 4-bit Qwen3 rescue SLM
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


def _maybe_load_slm(engines: dict[str, object], device: str, allow_rescue_slm: bool) -> None:
    if allow_rescue_slm and (
        has_local_model("Qwen/Qwen3-1.7B", MODELS_DIR)
        or has_local_model("Qwen/Qwen3-0.6B", MODELS_DIR)
    ):
        try:
            from engines.phonetic_rescue_slm import PhoneticRescueSlm
            engines["slm"] = PhoneticRescueSlm("Qwen/Qwen3-1.7B", "Qwen/Qwen3-0.6B", device, MODELS_DIR)
        except Exception as e:
            print(f"[voice-worker] Optional rescue SLM skipped: {e}", flush=True)


def load_engines(profile: str, device: str, dtype_str: str, allow_rescue_slm: bool):
    os.makedirs(MODELS_DIR, exist_ok=True)
    engines: dict[str, object] = {}

    from engines.whisper_turbo import WhisperTurboEngine

    if profile == "whisper-turbo":
        engines["whisper"] = WhisperTurboEngine("openai/whisper-large-v3-turbo", device, dtype_str, MODELS_DIR)
        _maybe_load_slm(engines, device, allow_rescue_slm)
    elif profile == "dev-4gb":
        engines["whisper"] = WhisperTurboEngine("openai/whisper-small", device, dtype_str, MODELS_DIR)
    elif profile == "cpu":
        engines["whisper"] = WhisperTurboEngine("openai/whisper-small", "cpu", "float32", MODELS_DIR)
    else:
        # Map any unexpected/legacy profile safely onto English Whisper
        model_id = "openai/whisper-large-v3-turbo" if device.startswith("cuda") else "openai/whisper-small"
        engines["whisper"] = WhisperTurboEngine(model_id, device, dtype_str, MODELS_DIR)
        if device.startswith("cuda"):
            _maybe_load_slm(engines, device, allow_rescue_slm)

    return engines


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=45885)
    ap.add_argument("--profile", default="auto")
    ap.add_argument("--lang", default="en")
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
            loaded = load_engines(hw.active_profile, hw.device, hw.dtype_str, not args.no_rescue_slm)
            engines.update(loaded)
        except Exception as e:
            load_error["msg"] = str(e)
            print(f"[voice-worker] Model load failed: {e}", flush=True)
        finally:
            engines_ready.set()

    def run_pass1(audio, is_final: bool, utterance_id: str) -> dict:
        """Serialized GPU Pass 1: English-only Whisper inference."""
        t0 = time.perf_counter()
        text_en = ""
        conf_en = 0.0
        errors: list[str] = []

        # Back off partial inference smoothly when system-wide GPU load nears 70%
        if not is_final and not gpu_guard.allow_partial():
            return {"type": "skip"}

        with gpu_guard.exec_lock:
            if "whisper" in engines:
                try:
                    text_en, conf_en = engines["whisper"].transcribe(audio, "en", is_final)
                except Exception as e:
                    errors.append(f"whisper: {e}")

        asr_ms = round((time.perf_counter() - t0) * 1000, 1)
        payload = {
            "type": "transcript",
            "pass": 1,
            "utteranceId": utterance_id,
            "textEn": text_en,
            "confEn": conf_en,
            "isFinal": is_final,
            "vadMs": 1,
            "asrMs": asr_ms,
        }
        if errors:
            payload["engineErrors"] = errors
        return payload

    def run_rescue_slm(utterance_id: str, transcripts: list[str]) -> dict:
        """Pass 2 (on-demand only): 4-bit Qwen3-1.7B English mispronunciation rescue under GPU guardrail."""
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
        state = {"listening": False}
        final_queue: asyncio.Queue = asyncio.Queue(maxsize=12)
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
                    res = await loop.run_in_executor(None, run_pass1, audio, True, uid)
                    await send_json(res)
                    if res.get("engineErrors"):
                        await send_json({"type": "error", "message": "; ".join(res["engineErrors"])})
                if latest_partial["audio"] is not None:
                    audio = latest_partial["audio"]
                    latest_partial["audio"] = None
                    res = await loop.run_in_executor(None, run_pass1, audio, False, "")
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
                        if "whisper" in engines and isinstance(data.get("customKeyterms"), list):
                            engines["whisper"].set_custom_keyterms(data["customKeyterms"])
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
