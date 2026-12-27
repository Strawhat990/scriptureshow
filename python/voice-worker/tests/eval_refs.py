"""Quick offline self-check for voice-worker modules (syntax + hardware detect + VAD)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engines.hardware import detect_hardware
from vad import StreamingVad
import numpy as np


def main() -> None:
    hw = detect_hardware("auto")
    print("Hardware:", hw)
    vad = StreamingVad()
    silence = (np.zeros(16000, dtype=np.int16)).tobytes()
    out = vad.push_pcm16(silence)
    assert len(out) == 0, f"Expected no speech on silence, got {len(out)}"
    print("VAD silence gate: OK")
    print("Voice worker self-check PASSED.")


if __name__ == "__main__":
    main()
