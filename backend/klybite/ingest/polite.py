"""A slow, polite HTTP client for public sources: one request at a time, a delay
between requests, and retries with backoff on 429, 5xx and replies that aren't JSON."""

from __future__ import annotations

import time
from collections.abc import Callable

import httpx

RETRY_STATUSES = {429, 500, 502, 503, 504}
USER_AGENT = "klybite-ingest (+https://github.com/jacobkly/klybite)"


class PoliteClient:
    def __init__(
        self,
        *,
        headers: dict[str, str] | None = None,
        client: httpx.Client | None = None,
        delay: float = 1.0,
        retries: int = 5,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.client = client or httpx.Client(timeout=120)
        self.client.headers.update({"User-Agent": USER_AGENT} | (headers or {}))
        self.delay, self.retries, self.sleep = delay, retries, sleep
        self._last = 0.0

    def get_json(self, url: str, params: dict | None = None):
        return self._json("GET", url, params=params)

    def post_json(self, url: str, body: dict, params: dict | None = None):
        """For sources that search with a POST. Safe to retry, since it only reads."""
        return self._json("POST", url, json=body, params=params)

    def _json(self, method: str, url: str, **kw):
        for attempt in range(self.retries):
            wait = self._last + self.delay - time.monotonic()
            if wait > 0:
                self.sleep(wait)
            self._last = time.monotonic()
            try:
                r = self.client.request(method, url, **kw)
            except httpx.TransportError:
                if attempt == self.retries - 1:
                    raise
            else:
                if r.status_code not in RETRY_STATUSES:
                    r.raise_for_status()
                    try:
                        return r.json()
                    except ValueError:  # an empty or HTML page sent as a 200
                        if attempt == self.retries - 1:
                            raise
                elif attempt == self.retries - 1:
                    r.raise_for_status()
            self.sleep(2**attempt)
        raise AssertionError("unreachable")
