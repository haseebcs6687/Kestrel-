"""Bounded background/inline HTTP transport with exponential backoff and retry."""

from __future__ import annotations

import logging
import queue
import random
import threading
import time
from collections.abc import Callable
from typing import Any

import httpx

logger = logging.getLogger("kestrel_client")

_HTTP_TIMEOUT = httpx.Timeout(connect=2.0, read=5.0, write=5.0, pool=2.0)


class Transport:
    """Thread-safe bounded telemetry dispatcher for Kestrel ingestion API."""

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str,
        queue_size: int = 1000,
        background: bool = True,
        http_client: httpx.Client | None = None,
        max_retries: int = 3,
        backoff_base: float = 0.5,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._api_key = api_key
        self._endpoint = f"{base_url}/api/v1/ingest/events"
        self._background = background
        self._max_retries = max(0, max_retries)
        self._backoff_base = max(0.0, backoff_base)
        self._sleep = sleep

        self._owns_client = http_client is None
        self._client = (
            http_client if http_client is not None else httpx.Client(timeout=_HTTP_TIMEOUT)
        )

        self._lock = threading.Lock()
        self._idle_cond = threading.Condition(self._lock)
        self._pending = 0
        self._queued = 0
        self._sent = 0
        self._dropped = 0
        self._failed = 0
        self._auth_disabled = False
        self._closed = False
        self._abandoned = False
        self._stop_event = threading.Event()
        self._last_4xx_warn_ts: float = -1000.0

        self._queue: queue.Queue[dict[str, Any] | None] | None = None
        self._thread: threading.Thread | None = None
        if self._background:
            self._queue = queue.Queue(maxsize=max(1, queue_size))
            self._thread = threading.Thread(
                target=self._worker_loop,
                name="kestrel-telemetry-sender",
                daemon=True,
            )
            self._thread.start()

    def enqueue(self, payload: dict[str, Any]) -> None:
        """Enqueue a normalized event without blocking; drops newest if queue is full."""
        with self._lock:
            if self._closed:
                return
            if self._auth_disabled:
                self._failed += 1
                return

        if not self._background:
            with self._lock:
                self._queued += 1
                self._pending += 1
            self._dispatch_and_complete(payload)
            return

        if self._queue is None:
            return
        try:
            with self._lock:
                self._queue.put_nowait(payload)
                self._queued += 1
                self._pending += 1
        except queue.Full:
            with self._lock:
                self._dropped += 1

    def increment_failed(self) -> None:
        """Increment failed counter for events rejected during local normalization."""
        with self._lock:
            self._failed += 1

    def flush(self, timeout: float = 5.0) -> bool:
        """Wait up to timeout seconds for queued/in-flight events to finish sending."""
        if not self._background:
            return True
        deadline = time.monotonic() + max(0.0, timeout)
        with self._idle_cond:
            while self._pending > 0:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return False
                self._idle_cond.wait(timeout=remaining)
            return True

    def close(self) -> None:
        """Idempotently flush queue, stop background worker, and close owned HTTP client."""
        with self._lock:
            if self._closed:
                return
        self.flush(timeout=5.0)
        with self._lock:
            self._closed = True
            self._stop_event.set()
            if self._queue is not None:
                while True:
                    try:
                        leftover = self._queue.get_nowait()
                    except queue.Empty:
                        break
                    if leftover is not None:
                        self._failed += 1
                        self._pending = max(0, self._pending - 1)

        if self._thread is not None and self._queue is not None:
            try:
                self._queue.put_nowait(None)
            except queue.Full:
                pass
            self._thread.join(timeout=3.0)
            if self._thread.is_alive():
                with self._lock:
                    self._abandoned = True
                    if self._pending > 0:
                        self._failed += self._pending
                        self._pending = 0

        if self._owns_client:
            try:
                self._client.close()
            except Exception as exc:
                logger.debug("Error closing HTTP client: %s", type(exc).__name__)

    def stats(self) -> dict[str, int]:
        """Return snapshot of delivery statistics."""
        with self._lock:
            return {
                "queued": self._queued,
                "sent": self._sent,
                "dropped": self._dropped,
                "failed": self._failed,
            }

    def _worker_loop(self) -> None:
        if self._queue is None:
            return
        while True:
            item = self._queue.get()
            if item is None:
                return
            self._dispatch_and_complete(item)

    def _dispatch_and_complete(self, payload: dict[str, Any]) -> None:
        try:
            self._send_with_retries(payload)
        except Exception as exc:
            with self._lock:
                self._failed += 1
            logger.warning("Unexpected transport error: %s", type(exc).__name__)
        finally:
            with self._idle_cond:
                self._pending = max(0, self._pending - 1)
                if self._pending == 0:
                    self._idle_cond.notify_all()

    def _send_with_retries(self, payload: dict[str, Any]) -> None:
        with self._lock:
            if self._auth_disabled:
                self._failed += 1
                return

        headers = {"X-API-Key": self._api_key}
        for attempt in range(self._max_retries + 1):
            if self._stop_event.is_set():
                with self._lock:
                    if not self._abandoned:
                        self._failed += 1
                return
            try:
                resp = self._client.post(self._endpoint, json=payload, headers=headers)
            except Exception as exc:
                if attempt < self._max_retries and not self._stop_event.is_set():
                    self._backoff_sleep(attempt)
                    continue
                with self._lock:
                    if not self._abandoned:
                        self._failed += 1
                logger.debug("Ingest network error after retries: %s", type(exc).__name__)
                return

            code = resp.status_code
            if code in (200, 201):
                with self._lock:
                    self._sent += 1
                return

            if code == 401:
                with self._lock:
                    should_log = not self._auth_disabled
                    self._auth_disabled = True
                    if not self._abandoned:
                        self._failed += 1
                if should_log:
                    logger.warning("authentication failed, Kestrel telemetry disabled")
                return

            if code == 429 or code >= 500:
                if attempt < self._max_retries and not self._stop_event.is_set():
                    self._backoff_sleep(attempt)
                    continue
                with self._lock:
                    if not self._abandoned:
                        self._failed += 1
                logger.debug("Ingest failed with status %d after retries", code)
                return

            # 4xx (including 422) -> drop without retrying
            with self._lock:
                if not self._abandoned:
                    self._failed += 1
            self._log_4xx_rate_limited(resp)
            return

    def _backoff_sleep(self, attempt: int) -> None:
        if self._backoff_base <= 0:
            delay = 0.0
        else:
            base = self._backoff_base * (2**attempt)
            jitter = random.uniform(0.0, 0.25 * base)  # noqa: S311
            delay = base + jitter

        if self._sleep is time.sleep:
            self._stop_event.wait(timeout=delay)
        else:
            self._sleep(delay)

    def _log_4xx_rate_limited(self, resp: httpx.Response) -> None:
        now = time.monotonic()
        with self._lock:
            if now - self._last_4xx_warn_ts < 60.0:
                return
            self._last_4xx_warn_ts = now

        fields: list[str] = []
        if resp.status_code == 422:
            try:
                body = resp.json()
                detail = body.get("detail") if isinstance(body, dict) else None
                if isinstance(detail, list):
                    locs = set()
                    for err in detail:
                        if isinstance(err, dict) and isinstance(err.get("loc"), list):
                            locs.add(".".join(str(part) for part in err["loc"]))
                    fields = sorted(locs)
            except Exception:
                fields = []

        if fields:
            logger.warning(
                "Ingest rejected with HTTP %d on fields: %s",
                resp.status_code,
                ", ".join(fields),
            )
        else:
            logger.warning("Ingest rejected with HTTP %d", resp.status_code)
