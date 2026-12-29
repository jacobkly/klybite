"""The API and the ingest job sign in to Postgres as themselves, each with only what it needs."""

import os

import asyncpg
import pytest
from test_schema import OWN_TABLES

from klybite import logins

pytestmark = pytest.mark.anyio

ACCOUNTS = {"app_user", "user_session", "user_email_token"}
# Nothing reads these over the API. raw_record points at the pages as fetched, which can hold
# more than we show.
NOT_FOR_THE_API = {
    "raw_record",
    "correction_request",
    "geocode_cache",
    "establishment_source_link",
}
# Rows that only migrations write.
REFERENCE = {"jurisdiction", "rating_system", "rating_method"}
WRITES = ("INSERT", "UPDATE", "DELETE")


@pytest.fixture
def db_role():
    return None


async def own_tables(db) -> set[str]:
    return {t["relname"] for t in await db.fetch(OWN_TABLES)}


async def allowed(db, role: str, *actions: str) -> set[str]:
    """Tables where the role has every one of these, by grant and by row policy."""
    rows = await db.fetch(
        """
        select c.relname from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
          and (select bool_and(has_table_privilege($1, c.oid, a)) from unnest($2::text[]) a)
          and (select bool_and(exists (
                 select 1 from pg_policies p
                 where p.schemaname = 'public' and p.tablename = c.relname
                   and $1::name = any(p.roles) and p.cmd in (a, 'ALL')))
               from unnest($2::text[]) a)
        """,
        role,
        list(actions),
    )
    return {r["relname"] for r in rows}


async def test_every_table_is_decided_on(db):
    """A new table needs its own grants and policies. This fails until a migration adds them."""
    tables = await own_tables(db)
    assert await allowed(db, "klybite_api", "SELECT") == tables - NOT_FOR_THE_API
    assert await allowed(db, "klybite_ingest", "SELECT") == tables - ACCOUNTS - {
        "correction_request"
    }


async def test_the_api_only_writes_accounts(db):
    for action in WRITES:
        assert await allowed(db, "klybite_api", action) == ACCOUNTS


async def test_ingest_only_writes_inspection_data(db):
    tables = await own_tables(db)
    for action in WRITES:
        assert await allowed(db, "klybite_ingest", action) == tables - ACCOUNTS - REFERENCE - {
            "correction_request"
        }


async def test_ingest_cant_read_what_people_send_us(db):
    """It moves a correction to another place when two are joined, and sees nothing else."""
    rows = await db.fetch(
        "select attname from pg_attribute where attrelid = 'correction_request'::regclass "
        "and attnum > 0 and (has_column_privilege('klybite_ingest', attrelid, attnum, 'SELECT') "
        "or has_column_privilege('klybite_ingest', attrelid, attnum, 'UPDATE'))"
    )
    assert [r["attname"] for r in rows] == ["establishment_id"]


@pytest.mark.parametrize("role", ["klybite_api", "klybite_ingest"])
async def test_neither_login_has_power_over_the_server(db, role):
    row = await db.fetchrow(
        "select rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls "
        "from pg_roles where rolname = $1",
        role,
    )
    assert not any(row.values())
    assert not await db.fetchval("select has_schema_privilege($1, 'public', 'CREATE')", role)
    owns = "select count(*) from pg_class where relowner = $1::regrole"
    assert await db.fetchval(owns, role) == 0
    belongs_to = "select count(*) from pg_auth_members where member = $1::regrole"
    assert await db.fetchval(belongs_to, role) == 0


@pytest.mark.parametrize(
    "sql",
    [
        "update establishment set name = 'x'",
        "delete from inspection",
        "insert into klybite_rating default values",
        "truncate violation",
        "drop table violation",
        "create table mine (id int)",
        "create temp table mine (id int)",
        "select * from raw_record",
        "select pg_read_file('/etc/passwd')",
        "copy source to program 'id'",
        "alter role klybite_api superuser",
        "set role klybite_ingest",
    ],
)
async def test_the_api_login_is_refused(db, sql):
    # Really signs in as the API would. `set role` from the owner would allow the last one.
    await db.execute("set local session authorization klybite_api")
    with pytest.raises(asyncpg.InsufficientPrivilegeError):
        await db.execute(sql)


async def test_logins_sets_and_changes_a_password(db):
    async def stored() -> str:
        return await db.fetchval(
            "select rolpassword from pg_authid where rolname = 'klybite_api' and rolcanlogin"
        )

    await logins.set_passwords(db, {"klybite_api": "one'; drop table source; --"})
    first = await stored()
    assert first.startswith("SCRAM-SHA-256$")
    await logins.set_passwords(db, {"klybite_api": "two"})
    assert await stored() != first
    assert await db.fetchval("select count(*) from source") > 0


async def test_the_logins_only_open_our_database(db):
    await logins.close_spare_databases(db)
    for role in logins.ENV:
        can = "select has_database_privilege($1, $2, 'connect')"
        assert await db.fetchval(can, role, await db.fetchval("select current_database()"))
        assert not await db.fetchval(can, role, "postgres")
        assert not await db.fetchval(can, role, "template1")


async def test_logins_refuses_an_empty_password(db):
    with pytest.raises(ValueError, match="KLYBITE_API_PASSWORD"):
        logins.from_env({"KLYBITE_API_PASSWORD": "", "KLYBITE_INGEST_PASSWORD": "x"})


async def test_the_passwords_really_sign_in(db):
    """Over a real connection, so on a role made for this test and dropped after."""
    owner = await asyncpg.connect(os.environ["DATABASE_URL"])
    try:
        await owner.execute("drop role if exists klybite_test_login")
        await owner.execute("create role klybite_test_login nologin in role klybite_api")
        await logins.set_passwords(owner, {"klybite_test_login": "p' w%\\"})
        conn = await asyncpg.connect(
            os.environ["DATABASE_URL"], user="klybite_test_login", password="p' w%\\"
        )
        assert await conn.fetchval("select current_user") == "klybite_test_login"
        await conn.close()
        with pytest.raises(asyncpg.InvalidPasswordError):
            await asyncpg.connect(
                os.environ["DATABASE_URL"], user="klybite_test_login", password="wrong"
            )
    finally:
        await owner.execute("drop role if exists klybite_test_login")
        await owner.close()
