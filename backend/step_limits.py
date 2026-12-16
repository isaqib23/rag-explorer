"""Per-step wall clock budget, propagated to blocking Ollama calls."""

import time
from contextvars import ContextVar

deadline: ContextVar[float | None] = ContextVar("step_deadline", default=None)


def remaining(default):
    end = deadline.get()
    if end is None:
        return default
    seconds = end - time.monotonic()
    if seconds <= 0:
        raise TimeoutError
    return min(default, seconds)
