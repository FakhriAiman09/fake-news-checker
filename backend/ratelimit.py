"""Tiny in-memory rate limiter (no extra package). Protects your Anthropic bill if the backend is ever exposed."""
import threading
import time
from collections import defaultdict, deque
from functools import wraps

from flask import jsonify, request

import config


class RateLimiter:
    def __init__(self, window_seconds=60):
        self.window = window_seconds
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key, limit, now=None):
        """-> (allowed, retry_after_seconds)."""
        if limit <= 0:
            return True, 0
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] >= self.window:
                hits.popleft()
            if len(hits) >= limit:
                return False, max(1, int(self.window - (now - hits[0])) + 1)
            hits.append(now)
            if len(self._hits) > 5000:  # keep memory bounded
                for stale in [k for k, v in self._hits.items() if not v or now - v[-1] >= self.window]:
                    del self._hits[stale]
            return True, 0

    def reset(self):
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()


def rate_limited(view):
    @wraps(view)
    def inner(*args, **kwargs):
        allowed, retry = limiter.check(f"{request.remote_addr}:{request.endpoint}", config.RATE_LIMIT_PER_MIN)
        if not allowed:
            response = jsonify({"error": f"Too many requests. Try again in {retry} seconds."})
            response.status_code = 429
            response.headers["Retry-After"] = str(retry)
            return response
        return view(*args, **kwargs)
    return inner
