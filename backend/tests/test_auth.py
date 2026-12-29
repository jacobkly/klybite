import re

import httpx
import pytest
from conftest import as_api

from klybite import mail
from klybite.api import auth

pytestmark = pytest.mark.anyio

WEB = "http://localhost:3001"
PASSWORD = "correct horse battery"


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[mail.Email] = []

    async def send(self, email: mail.Email) -> None:
        self.sent.append(email)

    def token(self, i: int = -1) -> str:
        return re.search(r"#token=(\S+)", self.sent[i].text).group(1)


@pytest.fixture
async def mailer():
    return FakeMailer()


@pytest.fixture
def db_role():
    return None


@pytest.fixture
async def client_factory(db, mailer, monkeypatch):
    """Makes API clients with their own cookie jars, over the test transaction."""
    from klybite.api.db import get_conn
    from klybite.api.main import app

    monkeypatch.delenv("KLYBITE_WEB_ORIGINS", raising=False)
    monkeypatch.setenv("KLYBITE_WEB_URL", WEB)

    app.dependency_overrides[get_conn] = as_api(db)
    app.dependency_overrides[auth.get_mailer] = lambda: mailer
    clients = []

    def make() -> httpx.AsyncClient:
        c = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test")
        clients.append(c)
        return c

    yield make
    for c in clients:
        await c.aclose()
    app.dependency_overrides.clear()


@pytest.fixture
async def client(client_factory):
    return client_factory()


async def register(client, username="pho_fan", email="Pho.Fan@Example.com", password=PASSWORD):
    return await client.post(
        "/v1/auth/register", json={"username": username, "email": email, "password": password}
    )


async def test_register_signs_in_and_sends_a_confirmation_link(client, mailer, db):
    r = await register(client)
    assert r.status_code == 201
    user = r.json()["data"]
    assert user["username"] == "pho_fan"
    assert user["email"] == "pho.fan@example.com"
    assert user["email_verified"] is False
    assert r.headers["cache-control"] == "no-store"

    cookie = r.cookies[auth.COOKIE]
    set_cookie = r.headers["set-cookie"].lower()
    assert "httponly" in set_cookie and "secure" in set_cookie and "samesite=lax" in set_cookie

    me = await client.get("/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["data"]["id"] == user["id"]
    assert me.headers["cache-control"] == "no-store"

    assert len(mailer.sent) == 1
    sent = mailer.sent[0]
    assert sent.to == "pho.fan@example.com"
    assert f"{WEB}/verify-email#token=" in sent.text

    # Secrets are stored hashed, never as given
    row = await db.fetchrow("select password_hash from app_user")
    assert row["password_hash"].startswith("$argon2id$")
    assert PASSWORD not in row["password_hash"]
    stored = await db.fetchval(
        "select count(*) from user_session where token_hash = $1", cookie.encode()
    )
    assert stored == 0
    assert await db.fetchval("select count(*) from user_session") == 1


async def test_verify_email_works_once(client, mailer):
    await register(client)
    token = mailer.token()
    r = await client.post("/v1/auth/verify-email", json={"token": token})
    assert r.status_code == 200
    assert r.json()["data"]["email_verified"] is True
    again = await client.post("/v1/auth/verify-email", json={"token": token})
    assert again.status_code == 400
    bad = await client.post("/v1/auth/verify-email", json={"token": "x" * 43})
    assert bad.status_code == 400


async def test_username_and_email_must_be_unique(client):
    await register(client)
    r = await register(client, username="PHO_FAN", email="other@example.com")
    assert r.status_code == 409
    assert r.json()["detail"] == "That username is taken"
    r = await register(client, username="someone", email="PHO.FAN@example.com")
    assert r.status_code == 409
    assert "email" in r.json()["detail"]


@pytest.mark.parametrize(
    "body",
    [
        {"username": "ab", "email": "a@example.com", "password": PASSWORD},
        {"username": "has space", "email": "a@example.com", "password": PASSWORD},
        {"username": "okname", "email": "not-an-email", "password": PASSWORD},
        {"username": "okname", "email": "a@example.com", "password": "short"},
    ],
)
async def test_register_validates_input(client, body):
    r = await client.post("/v1/auth/register", json=body)
    assert r.status_code == 422


async def test_login_logout(client_factory):
    first = client_factory()
    await register(first)
    other = client_factory()

    for login in ("pho_fan", "PHO_FAN", "pho.fan@EXAMPLE.com"):
        r = await other.post("/v1/auth/login", json={"login": login, "password": PASSWORD})
        assert r.status_code == 200, login
        assert r.json()["data"]["username"] == "pho_fan"

    wrong = await other.post("/v1/auth/login", json={"login": "pho_fan", "password": "nope nope"})
    unknown = await other.post("/v1/auth/login", json={"login": "nobody", "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["detail"] == unknown.json()["detail"]

    assert (await other.get("/v1/auth/me")).status_code == 200
    out = await other.post("/v1/auth/logout")
    assert out.status_code == 204
    assert (await other.get("/v1/auth/me")).status_code == 401
    # Signing out one browser leaves the other signed in
    assert (await first.get("/v1/auth/me")).status_code == 200


async def test_too_many_failed_logins_locks_the_account(client):
    await register(client)
    for _ in range(auth.MAX_FAILED_LOGINS):
        r = await client.post("/v1/auth/login", json={"login": "pho_fan", "password": "wrong one"})
        assert r.status_code == 401
    r = await client.post("/v1/auth/login", json={"login": "pho_fan", "password": PASSWORD})
    assert r.status_code == 429


async def test_successful_login_resets_the_failure_count(client, db):
    await register(client)
    await client.post("/v1/auth/login", json={"login": "pho_fan", "password": "wrong one"})
    assert await db.fetchval("select failed_logins from app_user") == 1
    await client.post("/v1/auth/login", json={"login": "pho_fan", "password": PASSWORD})
    assert await db.fetchval("select failed_logins from app_user") == 0


async def test_password_reset(client_factory, mailer, db):
    signed_in = client_factory()
    await register(signed_in)
    anon = client_factory()

    r = await anon.post("/v1/auth/forgot-password", json={"email": "nobody@example.com"})
    assert r.status_code == 204
    assert len(mailer.sent) == 1  # only the sign-up email

    r = await anon.post("/v1/auth/forgot-password", json={"email": "PHO.FAN@example.com"})
    assert r.status_code == 204
    assert len(mailer.sent) == 2
    assert f"{WEB}/reset-password#token=" in mailer.sent[-1].text
    token = mailer.token()

    new = "a brand new password"
    r = await anon.post("/v1/auth/reset-password", json={"token": token, "password": new})
    assert r.status_code == 200
    assert r.json()["data"]["email_verified"] is True  # they proved they get the email
    assert (await anon.get("/v1/auth/me")).status_code == 200
    # Every other browser is signed out
    assert (await signed_in.get("/v1/auth/me")).status_code == 401

    old = await anon.post("/v1/auth/login", json={"login": "pho_fan", "password": PASSWORD})
    assert old.status_code == 401
    ok = await anon.post("/v1/auth/login", json={"login": "pho_fan", "password": new})
    assert ok.status_code == 200

    reuse = await anon.post("/v1/auth/reset-password", json={"token": token, "password": new})
    assert reuse.status_code == 400


async def test_expired_reset_link_is_refused(client, mailer, db):
    await register(client)
    await client.post("/v1/auth/forgot-password", json={"email": "pho.fan@example.com"})
    await db.execute("update user_email_token set expires_at = now() - interval '1 second'")
    r = await client.post(
        "/v1/auth/reset-password", json={"token": mailer.token(), "password": "another password"}
    )
    assert r.status_code == 400


async def test_emails_are_throttled(client, mailer):
    await register(client)
    for _ in range(3):
        await client.post("/v1/auth/forgot-password", json={"email": "pho.fan@example.com"})
        await client.post("/v1/auth/resend-verification")
    # Sign-up email plus one reset. Repeats within a minute are dropped
    assert len(mailer.sent) == 2


async def test_resend_verification_needs_sign_in(client):
    r = await client.post("/v1/auth/resend-verification")
    assert r.status_code == 401


async def test_posts_from_other_sites_are_refused(client):
    body = {"username": "pho_fan", "email": "a@example.com", "password": PASSWORD}
    r = await client.post("/v1/auth/register", json=body, headers={"Origin": "https://evil.test"})
    assert r.status_code == 403
    r = await client.post("/v1/auth/register", json=body, headers={"Origin": WEB})
    assert r.status_code == 201


async def test_cors_allows_credentials_only_for_the_web_app(client):
    pre = await client.options(
        "/v1/auth/login",
        headers={"Origin": WEB, "Access-Control-Request-Method": "POST"},
    )
    assert pre.headers["access-control-allow-origin"] == WEB
    assert pre.headers["access-control-allow-credentials"] == "true"

    other = await client.options(
        "/v1/auth/login",
        headers={"Origin": "https://evil.test", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in other.headers

    public = await client.get("/health", headers={"Origin": "https://anyone.test"})
    assert public.headers["access-control-allow-origin"] == "*"


def test_mailer_falls_back_to_the_log_without_a_key(monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    assert isinstance(mail.from_env(), mail.LogMailer)
    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.setenv("KLYBITE_MAIL_FROM", "Klybite <hello@example.com>")
    assert isinstance(mail.from_env(), mail.ResendMailer)


@pytest.mark.parametrize("setting", [None, "", "false"])
async def test_accounts_are_off_unless_asked_for(monkeypatch, setting):
    """No database here on purpose: nothing may run before the switch."""
    from klybite.api.main import app

    if setting is None:
        monkeypatch.delenv("KLYBITE_ACCOUNTS")
    else:
        monkeypatch.setenv("KLYBITE_ACCOUNTS", setting)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        body = {"username": "sam", "email": "sam@example.org", "password": PASSWORD}
        assert (await client.post("/v1/auth/register", json=body)).status_code == 404
        assert (await client.get("/v1/auth/me")).status_code == 404
