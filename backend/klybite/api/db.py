"""Connection pool. One per process, opened in the app lifespan."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator

import asyncpg
from fastapi import Request


async def open_pool() -> asyncpg.Pool | None:
    url = os.environ.get("DATABASE_URL")
    if not url:
        return None
    return await asyncpg.create_pool(url, min_size=1, max_size=10, command_timeout=30)


async def get_conn(request: Request) -> AsyncIterator[asyncpg.Connection]:
    pool: asyncpg.Pool | None = getattr(request.app.state, "pool", None)
    if pool is None:
        raise RuntimeError("DATABASE_URL is not set")
    async with pool.acquire() as conn:
        yield conn
