"""End-to-end live test: spawns server.py, streams real 16kHz PCM audio through
Silero VAD v5 -> Whisper GPU -> WebSocket JSON transcripts."""
from __future__ import annotations
import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path
import numpy as np
import soundfile as sf
import websockets

HERE = Path(__file__).resolve().parent
WORKER = HERE.parent


async def main() -> None:
    proc = subprocess.Popen(
        [sys.executable, str(WORKER / "server.py"), "--port", "45899", "--profile", "auto", "--lang", "auto"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        ws = None
        for _ in range(60):
            try:
                ws = await websockets.connect("ws://127.0.0.1:45899")
                break
            except Exception:
                await asyncio.sleep(0.5)
        if ws is None:
            out = proc.stdout.read() if proc.stdout else ""
            raise RuntimeError(f"Voice worker WS failed to start:\n{out}")

        while True:
            msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=60))
            if msg.get("type") == "loading":
                print("LOADING:", json.dumps(msg))
                continue
            if msg.get("type") == "error":
                raise RuntimeError(f"Voice worker error: {msg}")
            if msg.get("type") == "ready":
                print("READY:", json.dumps(msg))
                break
        await ws.send(json.dumps({"type": "listen", "active": True}))

        for wav_name in ["sample_matt511.wav", "sample_john316.wav"]:
            wav = HERE / wav_name
            a, sr = sf.read(wav, dtype="int16")
            padded = np.concatenate([a, np.zeros(int(sr * 0.7), dtype=np.int16)])
            pcm = padded.tobytes()
            t0 = time.perf_counter()
            for i in range(0, len(pcm), 4096):
                await ws.send(pcm[i : i + 4096])
                await asyncio.sleep(0.06)
            print(f"--- Streamed {wav_name} ({len(a)/sr:.2f}s audio) ---")
            while True:
                msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=20))
                if msg.get("type") == "telemetry":
                    continue
                if msg.get("type") == "error":
                    raise RuntimeError(f"ASR error: {msg}")
                if msg.get("type") != "transcript":
                    continue
                elapsed = (time.perf_counter() - t0) * 1000
                print(
                    f"  [{elapsed:5.0f}ms] final={str(msg['isFinal']):5s} "
                    f"asr={msg['asrMs']}ms en={msg['textEn']!r} ta={msg['textTa']!r}"
                )
                if msg["isFinal"]:
                    break

        await ws.close()
        print("E2E VOICE WORKER TEST PASSED!")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    asyncio.run(main())
