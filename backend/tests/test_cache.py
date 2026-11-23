"""Response cache, mostly against a small stub app with no database."""

import asyncio
import gzip
import json

import httpx
import pytest

from klybite.api import cache
from klybite.api.main import app as real_app

pytestmark = pytest.mark.anyio
PUBLIC = "public, max-age=300"


class Stub:
    """Counts calls and answers JSON with a changing generated_at."""

    def __init__(self):
        self.calls = 0
        self.status = 200
        self.cache_control = PUBLIC
        self.value = "x" * 2000
        self.gate: asyncio.Event | None = None
        self.fail = False

    async def __call__(self, scope, receive, send):
        self.calls += 1
        n = self.calls
        if self.gate is not None:
            await self.gate.wait()
        if self.fail:
            raise RuntimeError("database is down")
        data = {"v": self.value, "generated_at": f"t{n}"}
        body = json.dumps(data, separators=(",", ":")).encode()
        headers = [
            (b"content-type", b"application/json"),
            (b"cache-control", self.cache_control.encode()),
            (b"content-length", str(len(body)).encode()),
        ]
        await send({"type": "http.response.start", "status": self.status, "headers": headers})
        await send({"type": "http.response.body", "body": body})


@pytest.fixture
def clock(monkeypatch, no_response_cache):
    now = [1000.0]
    monkeypatch.setattr(cache, "TTL", 300)
    monkeypatch.setattr(cache, "_now", lambda: now[0])
    return now


@pytest.fixture
def stub():
    return Stub()


@pytest.fixture
def layer(stub):
    return cache.ResponseCache(stub)


@pytest.fixture
async def client(layer, clock):
    transport = httpx.ASGITransport(app=layer)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def settle(layer):
    while layer.running:
        await asyncio.sleep(0.01)


async def test_second_request_is_served_from_memory(client, stub):
    a = await client.get("/v1/facets")
    b = await client.get("/v1/facets")
    assert (a.headers["x-klybite-cache"], b.headers["x-klybite-cache"]) == ("miss", "hit")
    assert a.json() == b.json()
    assert b.headers["cache-control"] == PUBLIC
    assert stub.calls == 1


async def test_query_strings_are_separate(client, stub):
    await client.get("/v1/search?q=a")
    await client.get("/v1/search?q=b")
    assert stub.calls == 2


@pytest.mark.parametrize("path", ["/v1/auth/me", "/v1/status", "/v1/export/x.zip", "/health"])
async def test_never_cached_paths(client, stub, path):
    await client.get(path)
    await client.get(path)
    assert stub.calls == 2


def test_skip_list_matches_the_real_routes():
    paths = set(real_app.openapi()["paths"])
    for prefix in cache.SKIP:
        assert any(p.startswith(prefix) for p in paths), prefix
    # Anything with a session or an email token in it has to be skipped
    assert all(p.startswith(cache.SKIP) for p in paths if "auth" in p)


async def test_only_get_is_cached(client, stub):
    await client.post("/v1/facets")
    await client.post("/v1/facets")
    assert stub.calls == 2


@pytest.mark.parametrize(("status", "control"), [(404, PUBLIC), (500, PUBLIC), (200, "no-store")])
async def test_only_public_200s_are_kept(client, layer, stub, status, control):
    stub.status, stub.cache_control = status, control
    for _ in range(2):
        r = await client.get("/v1/facets")
        assert r.status_code == status
        assert "etag" not in r.headers
    assert stub.calls == 2
    assert not layer.entries


async def test_stale_copy_is_served_while_it_refreshes(client, layer, stub, clock):
    await client.get("/v1/facets")
    clock[0] += 301
    stub.value = "new"
    r = await client.get("/v1/facets")
    assert r.headers["x-klybite-cache"] == "stale"
    assert r.json()["v"] != "new"
    await settle(layer)
    r = await client.get("/v1/facets")
    assert r.headers["x-klybite-cache"] == "hit"
    assert r.json()["v"] == "new"


async def test_too_old_is_not_served(client, stub, clock):
    await client.get("/v1/facets")
    clock[0] += cache.TTL + cache.STALE + 1
    assert (await client.get("/v1/facets")).headers["x-klybite-cache"] == "miss"
    assert stub.calls == 2


async def test_failed_refresh_keeps_the_old_copy(client, layer, stub, clock):
    await client.get("/v1/facets")
    clock[0] += 301
    stub.fail = True
    assert (await client.get("/v1/facets")).status_code == 200
    await settle(layer)
    assert (await client.get("/v1/facets")).status_code == 200


async def test_error_on_a_miss_is_raised_and_not_kept(client, stub):
    stub.fail = True
    with pytest.raises(RuntimeError):
        await client.get("/v1/facets")
    stub.fail = False
    assert (await client.get("/v1/facets")).status_code == 200


async def test_a_burst_runs_the_query_once(client, stub):
    stub.gate = asyncio.Event()
    burst = [asyncio.create_task(client.get("/v1/facets")) for _ in range(20)]
    await asyncio.sleep(0.05)
    stub.gate.set()
    assert {(await t).status_code for t in burst} == {200}
    assert stub.calls == 1


async def test_one_visitor_leaving_does_not_fail_the_others(client, stub):
    stub.gate = asyncio.Event()
    first = asyncio.create_task(client.get("/v1/facets"))
    second = asyncio.create_task(client.get("/v1/facets"))
    await asyncio.sleep(0.05)
    first.cancel()
    await asyncio.sleep(0)
    stub.gate.set()
    assert (await second).status_code == 200
    assert stub.calls == 1


async def test_etag_survives_a_rebuild_of_the_same_data(client, layer, stub, clock):
    etag = (await client.get("/v1/facets")).headers["etag"]
    clock[0] += 301
    await client.get("/v1/facets")
    await settle(layer)
    assert stub.calls == 2
    r = await client.get("/v1/facets", headers={"If-None-Match": etag})
    assert (r.status_code, r.content) == (304, b"")
    assert r.headers["etag"] == etag
    assert r.headers["cache-control"] == PUBLIC

    stub.value = "changed"
    clock[0] += 301
    await client.get("/v1/facets")
    await settle(layer)
    r = await client.get("/v1/facets", headers={"If-None-Match": etag})
    assert r.status_code == 200


async def test_gzip_and_plain_clients_share_an_entry(client, stub):
    async def raw(encoding):
        headers = {"Accept-Encoding": encoding}
        async with client.stream("GET", "/v1/facets", headers=headers) as r:
            return r.headers, b"".join([c async for c in r.aiter_raw()])

    zh, z = await raw("gzip")
    ph, p = await raw("identity")
    assert zh["content-encoding"] == "gzip"
    assert "content-encoding" not in ph
    assert zh["vary"] == ph["vary"] == "Accept-Encoding"
    assert gzip.decompress(z) == p
    assert (int(zh["content-length"]), int(ph["content-length"])) == (len(z), len(p))
    assert stub.calls == 1


async def test_memory_is_bounded(client, layer, stub, monkeypatch):
    monkeypatch.setattr(cache, "MAX_BYTES", 12_000)
    for i in range(20):
        await client.get(f"/v1/search?q={i}")
    assert 0 < layer.bytes <= 12_000
    assert layer.bytes == sum(e.size for e in layer.entries.values())
    queries = {k[1] for k in layer.entries}
    assert b"q=19" in queries
    assert b"q=0" not in queries


async def test_public_cors_header_never_depends_on_the_request():
    """Cloudflare keeps one copy, so a request without an Origin must get the header too."""
    transport = httpx.ASGITransport(app=real_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        for headers in ({}, {"Origin": "https://example.com"}, {"Cookie": "a=b"}):
            r = await c.get("/health", headers=headers)
            assert r.headers["access-control-allow-origin"] == "*"
            assert "origin" not in r.headers.get("vary", "").lower()
        r = await c.options(
            "/v1/facets",
            headers={"Origin": "https://example.com", "Access-Control-Request-Method": "GET"},
        )
        assert r.status_code == 200
        assert r.headers["access-control-allow-origin"] == "*"


async def test_real_endpoint_is_cached_end_to_end(api, monkeypatch):
    monkeypatch.setattr(cache, "TTL", 300)
    # A query string no other test uses, since the app's cache outlives one test
    url = "/v1/jurisdictions?cache_test=1"
    first = await api.get(url)
    second = await api.get(url)
    assert first.status_code == 200
    assert second.headers["x-klybite-cache"] == "hit"
    assert second.json() == first.json()
    assert second.headers["access-control-allow-origin"] == "*"
    cached = await api.get(url, headers={"If-None-Match": first.headers["etag"]})
    assert cached.status_code == 304
