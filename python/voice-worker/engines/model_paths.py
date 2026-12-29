"""Resolves flat local model folders (<MODELS_DIR>/<org>__<repo>) so models load 100% offline
without duplicating multi-GB weights into Hugging Face cache blobs/.
"""
from __future__ import annotations
from pathlib import Path

WEIGHT_SUFFIXES = (".safetensors", ".bin", ".nemo", ".pt", ".pth", ".onnx")


def local_model_dir(repo_id: str, models_dir: str) -> Path:
    return Path(models_dir) / repo_id.replace("/", "__")


def has_local_model(repo_id: str, models_dir: str) -> bool:
    d = local_model_dir(repo_id, models_dir)
    if not d.is_dir():
        return False
    for p in d.iterdir():
        if p.is_file() and p.suffix.lower() in WEIGHT_SUFFIXES and p.stat().st_size > 1_000_000:
            return True
    return False


def resolve_model_path(repo_id: str, models_dir: str) -> tuple[str, bool]:
    """Returns (path_or_repo_id, local_files_only)."""
    if has_local_model(repo_id, models_dir):
        return str(local_model_dir(repo_id, models_dir)), True
    return repo_id, False
