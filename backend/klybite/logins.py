"""The two database logins the server uses.

The migrations create `klybite_api` and `klybite_ingest` with their rights but no password. This
sets the passwords from the environment each time the API starts, so changing one means editing
.env and restarting. It also closes the empty databases every Postgres comes with, since nothing
here uses them.
"""

from __future__ import annotations

from collections.abc import Mapping

import asyncpg

ENV = {
    "klybite_api": "KLYBITE_API_PASSWORD",
    "klybite_ingest": "KLYBITE_INGEST_PASSWORD",
}


def from_env(env: Mapping[str, str]) -> dict[str, str]:
    if missing := [name for name in ENV.values() if not env.get(name)]:
        raise ValueError(f"{' and '.join(missing)} must be set")
    return {role: env[name] for role, name in ENV.items()}


async def set_passwords(conn: asyncpg.Connection, passwords: Mapping[str, str]) -> None:
    async with conn.transaction():
        # Postgres logs a statement that fails, and these have a password in them.
        await conn.execute("set local log_statement = 'none'")
        await conn.execute("set local log_min_error_statement = 'panic'")
        await conn.execute("set local log_min_duration_statement = -1")
        for role, password in passwords.items():
            # ALTER ROLE takes no parameters, so Postgres does the quoting.
            sql = await conn.fetchval(
                "select format('alter role %I login password %L', $1::text, $2::text)",
                role,
                password,
            )
            await conn.execute(sql)


async def close_spare_databases(conn: asyncpg.Connection) -> None:
    """Without this any login can open them and make temporary tables there."""
    await conn.execute("revoke connect, temporary on database postgres, template1 from public")
