"""Silero VAD v5 streaming speech gate with pre-roll + hangover (rejects music/silence)."""
from __future__ import annotations
from collections import deque
import numpy as np


class StreamingVad:
    def __init__(self, sample_rate: int = 16000, threshold: float = 0.48, hangover_ms: int = 520, pre_roll_ms: int = 260):
        self.sr = sample_rate
        self.threshold = threshold
        self.frame_samples = 512  # 32 ms @ 16 kHz (required by Silero VAD v5)
        self.hangover_frames = max(1, int((hangover_ms / 1000.0) * sample_rate / self.frame_samples))
        self.pre_roll_frames = max(1, int((pre_roll_ms / 1000.0) * sample_rate / self.frame_samples))
        self.partial_every_frames = max(8, int(0.80 * sample_rate / self.frame_samples))
        self.min_partial_samples = int(0.85 * sample_rate)
        self.max_utterance_samples = int(8.0 * sample_rate)

        self._ring = deque(maxlen=self.pre_roll_frames)
        self._buf = np.zeros(0, dtype=np.float32)
        self._byte_tail = b""
        self._utter: list[np.ndarray] = []
        self._in_speech = False
        self._silence_count = 0
        self._frames_in_utter = 0
        self._model = None

        try:
            from silero_vad import load_silero_vad
            self._model = load_silero_vad()
        except Exception:
            self._model = None

    def _speech_prob(self, frame: np.ndarray) -> float:
        if self._model is not None:
            import torch
            with torch.no_grad():
                return float(self._model(torch.from_numpy(frame), self.sr).item())
        # Energy fallback if Silero unavailable
        rms = float(np.sqrt(np.mean(frame * frame)))
        return min(1.0, rms * 18.0)

    def push_pcm16(self, pcm_bytes: bytes) -> list[tuple[np.ndarray, bool]]:
        """Returns list of (audio_f32_16k, is_final) chunks. Safely handles odd byte splits."""
        if not pcm_bytes:
            return []
        combined = self._byte_tail + pcm_bytes
        usable = len(combined) - (len(combined) % 2)
        self._byte_tail = combined[usable:]
        if usable == 0:
            return []
        f32 = np.frombuffer(combined[:usable], dtype=np.int16).astype(np.float32) / 32768.0
        self._buf = np.concatenate([self._buf, f32])
        events: list[tuple[np.ndarray, bool]] = []

        while len(self._buf) >= self.frame_samples:
            frame = self._buf[: self.frame_samples]
            self._buf = self._buf[self.frame_samples :]
            prob = self._speech_prob(frame)

            if prob >= self.threshold:
                if not self._in_speech:
                    self._in_speech = True
                    self._utter = list(self._ring)
                    self._frames_in_utter = len(self._utter)
                self._silence_count = 0
                self._utter.append(frame)
                self._frames_in_utter += 1

                if self._frames_in_utter % self.partial_every_frames == 0:
                    audio = np.concatenate(self._utter)
                    if len(audio) >= self.min_partial_samples:
                        events.append((audio, False))
                    if len(audio) >= self.max_utterance_samples:
                        events.append((audio, True))
                        self.reset()
            else:
                self._ring.append(frame)
                if self._in_speech:
                    self._utter.append(frame)
                    self._silence_count += 1
                    if self._silence_count >= self.hangover_frames:
                        audio = np.concatenate(self._utter)
                        if len(audio) >= int(0.35 * self.sr):
                            events.append((audio, True))
                        self.reset()
        return events

    def set_partial_interval_s(self, seconds: float) -> None:
        sec = max(0.5, min(2.0, float(seconds)))
        self.partial_every_frames = max(8, int(sec * self.sr / self.frame_samples))

    def reset(self) -> None:
        self._in_speech = False
        self._silence_count = 0
        self._frames_in_utter = 0
        self._utter = []
        self._byte_tail = b""
