"""SocrataClient against a fake portal. No network."""

import httpx
import pytest

from klybite.ingest.socrata import SocrataClient, SourceChanged

ROWS = [{"id": str(i)} for i in range(7)]


def portal(rows=ROWS, fail_first: int = 0, updated=(100, 100)):
    calls = {"n": 0, "meta": 0, "pages": []}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] <= fail_first:
            return httpx.Response(503)
        path = request.url.path
        if path.startswith("/api/views/"):
            calls["meta"] += 1
            return httpx.Response(200, json={"rowsUpdatedAt": updated[min(calls["meta"], 2) - 1]})
        q = request.url.params
        if q.get("$select") == "count(*)":
            return httpx.Response(200, json=[{"count": str(len(rows))}])
        assert q["$order"] == ":id"
        off, lim = int(q["$offset"]), int(q["$limit"])
        calls["pages"].append(off)
        return httpx.Response(200, json=rows[off : off + lim])

    return calls, httpx.Client(transport=httpx.MockTransport(handler))


def client(http, **kw) -> tuple[SocrataClient, list[float]]:
    slept: list[float] = []
    return SocrataClient("example.org", client=http, delay=0, sleep=slept.append, **kw), slept


def test_fetch_all_pages_until_a_short_page():
    calls, http = portal()
    c, _ = client(http)
    assert c.fetch_all("abcd-1234", page_size=3) == ROWS
    assert calls["pages"] == [0, 3, 6]


def test_exact_multiple_of_page_size_ends_on_empty_page():
    calls, http = portal(rows=ROWS[:6])
    c, _ = client(http)
    assert len(c.fetch_all("abcd-1234", page_size=3)) == 6
    assert calls["pages"] == [0, 3, 6]


def test_refresh_mid_pull_raises():
    _, http = portal(updated=(100, 200))
    c, _ = client(http)
    with pytest.raises(SourceChanged):
        c.fetch_all("abcd-1234", page_size=3)


def test_retries_with_backoff_then_succeeds():
    _, http = portal(fail_first=2)
    c, slept = client(http)
    assert c.count("abcd-1234") == 7
    assert slept == [1, 2]


def test_waits_as_long_as_the_source_asks():
    replies = [
        httpx.Response(429, headers={"Retry-After": "90"}),
        httpx.Response(503, headers={"Retry-After": "86400"}),
        httpx.Response(200, json=[{"count": "7"}]),
    ]
    http = httpx.Client(transport=httpx.MockTransport(lambda r: replies.pop(0)))
    c, slept = client(http)
    c.count("abcd-1234")
    assert slept == [90, 600]


def test_gives_up_after_retries():
    _, http = portal(fail_first=99)
    c, _ = client(http, retries=3)
    with pytest.raises(httpx.HTTPStatusError):
        c.count("abcd-1234")


def test_client_error_is_not_retried():
    http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(404)))
    c, slept = client(http)
    with pytest.raises(httpx.HTTPStatusError):
        c.count("abcd-1234")
    assert slept == []


def test_headers_and_token():
    seen = {}

    def handler(request):
        seen.update(request.headers)
        return httpx.Response(200, json=[{"count": "0"}])

    c, _ = client(httpx.Client(transport=httpx.MockTransport(handler)), app_token="tok")
    c.count("abcd-1234")
    assert seen["x-app-token"] == "tok"
    assert seen["user-agent"].startswith("klybite-ingest")


def test_rate_limit_spaces_requests():
    _, http = portal()
    slept: list[float] = []
    c = SocrataClient("example.org", client=http, delay=10, sleep=slept.append)
    c.count("a")
    c.count("a")
    assert len(slept) == 1 and 9 < slept[0] <= 10


def test_a_reply_that_isnt_json_is_tried_again():
    bodies = ["", "<html>Busy</html>", '[{"id": "1"}]']
    http = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, text=bodies.pop(0)))
    )
    c, slept = client(http)
    assert c.get_json("https://example.org/x") == [{"id": "1"}]
    assert slept == [1, 2]


def test_a_source_that_never_sends_json_still_fails():
    http = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, text="")))
    c, _ = client(http)
    with pytest.raises(ValueError):
        c.get_json("https://example.org/x")
