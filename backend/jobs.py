"""Jobs publish once. Failed imports leave the previous revision searchable."""

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from uuid import uuid4

import httpx
from fastapi import HTTPException

log = logging.getLogger("uvicorn.error")


class Jobs:
    def __init__(self):
        self.lock = Lock()
        self.pool = ThreadPoolExecutor(2)
        self.rows = {}

    def submit(self, space, work):
        key = uuid4().hex
        with self.lock:
            self.rows = {
                i: r
                for i, r in self.rows.items()
                if r["state"] == "running" or time.time() - r["started"] < 1800
            }
            if any(
                r["space"] == space and r["state"] == "running"
                for r in self.rows.values()
            ):
                raise HTTPException(
                    409, "An import or experiment is already running here."
                )
            if sum(r["state"] == "running" for r in self.rows.values()) >= 8:
                raise HTTPException(429, "Job queue full. Try again shortly.")
            self.rows[key] = dict(
                space=space,
                started=time.time(),
                state="running",
                percent=1,
                label="Queued",
            )

        def progress(percent, label, **values):
            with self.lock:
                self.rows[key].update(percent=percent, label=label, **values)

        def execute():
            for attempt in range(3):
                try:
                    result = work(progress)
                    progress(100, "Complete", state="done", result=result)
                    return
                except Exception as exc:
                    cause = exc.__cause__ or exc
                    if (
                        isinstance(cause, (httpx.TransportError, TimeoutError))
                        and attempt < 2
                    ):
                        progress(2, f"Retrying connection · {attempt + 1} of 2")
                        time.sleep(2**attempt)
                        continue
                    log.warning("Job %s failed (%s)", key, type(cause).__name__)
                    msg = (
                        exc.detail
                        if isinstance(exc, HTTPException)
                        else str(exc)
                        if isinstance(exc, ValueError)
                        else "Job failed. Check server logs."
                    )
                    progress(0, msg, state="failed")
                    return

        self.pool.submit(execute)
        return {"job": key}

    def status(self, key, space):
        with self.lock:
            row = self.rows.get(key)
            if not row or row["space"] != space:
                raise HTTPException(
                    404, "Job expired. Reload to see the current index."
                )
            return row.copy()
