import os

import asyncpg
import httpx
import pytest


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture(autouse=True)
def no_response_cache(monkeypatch):
    """Tests change data between requests. test_cache.py turns the cache back on."""
    from klybite.api import cache

    monkeypatch.setattr(cache, "TTL", 0)


@pytest.fixture(autouse=True)
def accounts_on(monkeypatch):
    """Accounts are off unless a server asks for them. test_auth.py checks the off switch."""
    monkeypatch.setenv("KLYBITE_ACCOUNTS", "true")


@pytest.fixture
async def db():
    """A connection to a migrated database, inside a transaction that is rolled back.

    Needs DATABASE_URL. Tests that use it are skipped without one, so unit tests
    still run with no database around.
    """
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL not set")
    conn = await asyncpg.connect(url)
    tx = conn.transaction()
    await tx.start()
    try:
        yield conn
    finally:
        await tx.rollback()
        await conn.close()


@pytest.fixture
async def api(db, tmp_path):
    """An API client over a database loaded from the King fixtures."""
    from test_ingest_db import TODAY, all_rows, fake_client

    from klybite.api.db import get_conn
    from klybite.api.main import app
    from klybite.ingest.run import run_king

    await run_king(db, client=fake_client(all_rows()), root=tmp_path, today=TODAY)

    async def conn():
        yield db

    app.dependency_overrides[get_conn] = conn
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


async def pid(db, business_id: str) -> str:
    """Public id of a fixture place, by its King business id."""
    return await db.fetchval(
        "select e.public_id from establishment e join establishment_source_link l "
        "on l.establishment_id = e.id where l.source_business_id = $1",
        business_id,
    )
