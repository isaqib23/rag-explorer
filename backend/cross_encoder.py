"""Local MS MARCO pair scoring. Only the explicit setup command downloads files."""

import hashlib
import os
import shutil
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from urllib.request import urlopen

import numpy as np

from .step_limits import remaining

MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"
REVISION = "233902d25c440f23af6f7d6e94d2946bac0bee0a"
FILES = {
    "tokenizer.json": "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
    "onnx/model.onnx": "5d3e70fd0c9ff14b9b5169a51e957b7a9c74897afd0a35ce4bd318150c1d4d4a",
}
DIRECTORY = Path(__file__).resolve().parents[1] / ".local" / "cross-encoder" / REVISION
_lock = Lock()


def verified(path, expected):
    if not path.is_file():
        return False
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest() == expected


def setup():
    DIRECTORY.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=DIRECTORY) as tmp:
        for name, digest in FILES.items():
            target = DIRECTORY / Path(name).name
            if verified(target, digest):
                continue
            local = Path(tmp) / target.name
            url = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}"
            with urlopen(url, timeout=120) as response, local.open("wb") as output:
                shutil.copyfileobj(response, output)
            if not verified(local, digest):
                raise ValueError(f"Invalid checksum for {name}")
            local.replace(target)


@cache
def _load():
    if not all(verified(DIRECTORY / Path(n).name, d) for n, d in FILES.items()):
        raise ValueError(
            "Cross-encoder files are missing or invalid. Run uv run python -m "
            "backend.cross_encoder or rebuild the Docker image."
        )
    import onnxruntime as ort
    from tokenizers import Tokenizer

    ort.disable_telemetry_events()
    tokenizer = Tokenizer.from_file(str(DIRECTORY / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding()
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(4, os.cpu_count() or 1)
    model = ort.InferenceSession(
        str(DIRECTORY / "model.onnx"), options, providers=["CPUExecutionProvider"]
    )
    return tokenizer, model


def pair_scores(question, passages):
    """Score pairs in bounded batches with dynamic padding on CPU."""
    with _lock:
        remaining(60)
        tokenizer, model = _load()
        logits = []
        for i in range(0, len(passages), 4):
            remaining(60)
            batch = tokenizer.encode_batch([(question, p) for p in passages[i : i + 4]])
            inputs = {
                name: np.asarray([getattr(row, attr) for row in batch], dtype=np.int64)
                for name, attr in (
                    ("input_ids", "ids"),
                    ("attention_mask", "attention_mask"),
                    ("token_type_ids", "type_ids"),
                )
            }
            logits.extend(model.run(["logits"], inputs)[0][:, 0])
    raw = np.asarray(logits, dtype=float)
    if not np.all(np.isfinite(raw)):
        raise ValueError("The cross-encoder returned invalid scores.")
    # Monotonic display scale, not a calibrated probability.
    return 1 / (1 + np.exp(-np.clip(raw, -50, 50)))


if __name__ == "__main__":
    setup()
