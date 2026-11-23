"""In-memory response cache for the public read endpoints.

The data changes about once a day, so there's no reason to run the same query for every
visitor. Entries are fresh for TTL seconds. After that, for up to STALE seconds, the old
copy is served right away while one background request refreshes it.

Only 200 responses marked `public` are kept. Account routes, the status check and the bulk
exports never go through here.
"""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import re
from collections import OrderedDict
from dataclasses import dataclass
from time import monotonic as _now

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

TTL = 300  # 0 turns the cache off
STALE = 3600
MAX_BYTES = 64 * 1024 * 1024
SKIP = ("/v1/auth", "/v1/status", "/v1/export")

# Changes on every build of a response, even when the data didn't.
_GENERATED_AT = re.compile(rb'"generated_at":"[^"]*"')


@dataclass
class Entry:
    status: int
    headers: list[tuple[bytes, bytes]]
    body: bytes
    zipped: bytes | None
    etag: str | None
    made_at: float

    @property
    def size(self) -> int:
        return len(self.body) + len(self.zipped or b"")


def _build(status: int, headers: list[tuple[bytes, bytes]], body: bytes) -> Entry:
    h = Headers(raw=headers)
    etag = zipped = None
    if status == 200 and "public" in h.get("cache-control", ""):
        digest = hashlib.sha256(_GENERATED_AT.sub(b"", body)).hexdigest()[:32]
        etag = f'W/"{digest}"'
        if len(body) >= 1000 and "content-encoding" not in h:
            zipped = gzip.compress(body, compresslevel=6, mtime=0)
    kept = [(k, v) for k, v in headers if k != b"content-length"]
    return Entry(status, kept, body, zipped, etag, _now())


class ResponseCache:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.entries: OrderedDict[tuple[str, bytes], Entry] = OrderedDict()
        self.bytes = 0
        self.running: dict[tuple[str, bytes], asyncio.Task[Entry]] = {}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            TTL <= 0
            or scope["type"] != "http"
            or scope["method"] != "GET"
            or not scope["path"].startswith("/v1/")
            or scope["path"].startswith(SKIP)
        ):
            await self.app(scope, receive, send)
            return

        key = (scope["path"], scope["query_string"])
        entry = self.entries.get(key)
        age = _now() - entry.made_at if entry else None
        if entry and age < TTL:
            state = "hit"
            self.entries.move_to_end(key)
        elif entry and age < TTL + STALE:
            state = "stale"
            self._start(key, scope)
        else:
            state = "miss"
            # Shielded so one visitor leaving doesn't cancel it for the others.
            entry = await asyncio.shield(self._start(key, scope))
        await self._reply(entry, state, Headers(scope=scope), send)

    def _start(self, key: tuple[str, bytes], scope: Scope) -> asyncio.Task[Entry]:
        """Run the request, or join the one already running for the same URL."""
        task = self.running.get(key)
        if task is None:
            task = asyncio.create_task(self._run(key, dict(scope)))
            self.running[key] = task
            task.add_done_callback(lambda t: self._finished(key, t))
        return task

    def _finished(self, key: tuple[str, bytes], task: asyncio.Task[Entry]) -> None:
        self.running.pop(key, None)
        if not task.cancelled():
            task.exception()  # a failed background refresh keeps the old copy

    async def _run(self, key: tuple[str, bytes], scope: Scope) -> Entry:
        status = 500
        headers: list[tuple[bytes, bytes]] = []
        chunks: list[bytes] = []
        sent = False

        async def receive() -> Message:
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": b"", "more_body": False}
            await asyncio.Event().wait()
            raise AssertionError

        async def collect(message: Message) -> None:
            nonlocal status, headers
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = list(message.get("headers", []))
            elif message["type"] == "http.response.body":
                chunks.append(message.get("body", b""))

        await self.app(scope, receive, collect)
        entry = await asyncio.to_thread(_build, status, headers, b"".join(chunks))
        if entry.etag is not None:
            self._keep(key, entry)
        elif status < 500:
            self._drop(key)
        return entry

    def _keep(self, key: tuple[str, bytes], entry: Entry) -> None:
        self._drop(key)
        if entry.size > MAX_BYTES // 4:
            return
        self.entries[key] = entry
        self.bytes += entry.size
        while self.bytes > MAX_BYTES:
            self._drop(next(iter(self.entries)))

    def _drop(self, key: tuple[str, bytes]) -> None:
        old = self.entries.pop(key, None)
        if old is not None:
            self.bytes -= old.size

    async def _reply(self, entry: Entry, state: str, request: Headers, send: Send) -> None:
        message: Message = {
            "type": "http.response.start",
            "status": entry.status,
            "headers": list(entry.headers),
        }
        headers = MutableHeaders(raw=message["headers"])
        body = entry.body
        if entry.etag is not None:
            headers["ETag"] = entry.etag
            headers["X-Klybite-Cache"] = state
            wanted = [t.strip() for t in request.get("if-none-match", "").split(",")]
            if entry.zipped is not None:
                headers.add_vary_header("Accept-Encoding")
            if entry.etag in wanted or "*" in wanted:
                message["status"] = 304
                body = b""
                del headers["content-type"]
            elif entry.zipped is not None and "gzip" in request.get("accept-encoding", ""):
                headers["Content-Encoding"] = "gzip"
                body = entry.zipped
        if message["status"] != 304:
            headers["Content-Length"] = str(len(body))
        message["headers"] = headers.raw
        await send(message)
        await send({"type": "http.response.body", "body": body})
