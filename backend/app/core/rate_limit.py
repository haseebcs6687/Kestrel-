"""In-memory sliding-window rate limiting for the authentication endpoints.

State lives in one process: several API replicas would each keep their own counts.
"""

import math
import threading
import time
from collections import deque
from collections.abc import Callable


class SlidingWindowLimiter:
    """Allow at most `limit` hits per key within `window_seconds`."""

    def __init__(
        self,
        *,
        limit: int,
        window_seconds: float,
        max_keys: int = 10_000,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._limit = limit
        self._window = window_seconds
        self._max_keys = max_keys
        self._clock = clock
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def acquire(self, key: str) -> int:
        """Record a hit and return 0, or return the seconds to wait without recording it."""
        with self._lock:
            now = self._clock()
            hits = self._hits.pop(key, None) or deque()
            while hits and now - hits[0] >= self._window:
                hits.popleft()
            # Re-inserting keeps the dict ordered by last use, so eviction drops the idlest key.
            self._hits[key] = hits
            if len(self._hits) > self._max_keys:
                del self._hits[next(iter(self._hits))]
            if len(hits) >= self._limit:
                return max(1, math.ceil(self._window - (now - hits[0])))
            hits.append(now)
            return 0

    def release(self, key: str) -> None:
        """Take back the newest hit, for an attempt that turned out to be legitimate."""
        with self._lock:
            hits = self._hits.get(key)
            if hits:
                hits.pop()

    def reset(self, key: str) -> None:
        """Forget every hit recorded for a key."""
        with self._lock:
            self._hits.pop(key, None)
