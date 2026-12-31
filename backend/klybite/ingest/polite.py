"""A slow, polite HTTP client for public sources: one request at a time, a delay
between requests, and retries with backoff on 429, 5xx and replies that aren't JSON.
It waits as long as the source asks it to."""

from __future__ import annotations

import time
from collections.abc import Callable

import httpx

RETRY_STATUSES = {429, 500, 502, 503, 504}
USER_AGENT = "klybite-ingest (+https://klybite.com)"
REFUSED_STATUSES = {401, 403, 429}
MAX_WAIT = 600.0  # seconds, the longest Retry-After we sit through


def refused(e: Exception) -> bool:
    """True when a source turned us away, not when it was just broken."""
    return isinstance(e, httpx.HTTPStatusError) and e.response.status_code in REFUSED_STATUSES


def _retry_after(r: httpx.Response) -> float:
    value = r.headers.get("Retry-After", "")
    return min(float(value), MAX_WAIT) if value.isdigit() else 0.0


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
        return self._send("GET", url, httpx.Response.json, params=params)

    def get_text(self, url: str) -> str:
        return self._send("GET", url, lambda r: r.text)

    def get_bytes(self, url: str) -> bytes:
        return self._send("GET", url, lambda r: r.content)

    def post_json(self, url: str, body: dict, params: dict | None = None):
        """For sources that search with a POST. Safe to retry, since it only reads."""
        return self._send("POST", url, httpx.Response.json, json=body, params=params)

    def _send(self, method: str, url: str, read: Callable, **kw):
        for attempt in range(self.retries):
            asked = 0.0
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
                        return read(r)
                    except ValueError:  # an empty or HTML page sent as a 200
                        if attempt == self.retries - 1:
                            raise
                elif attempt == self.retries - 1:
                    r.raise_for_status()
                asked = _retry_after(r)
            self.sleep(max(2.0**attempt, asked))
        raise AssertionError("unreachable")
