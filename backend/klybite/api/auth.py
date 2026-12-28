"""Accounts: sign up, sign in, sessions, email confirmation and password reset.

Self-hosted. Passwords are hashed with argon2id. A session is a random token in an
httpOnly cookie, and only its SHA-256 hash is stored. Emails go out through Resend
(klybite.mail). Links in emails point at the web app, which posts the token back here.

Settings (environment):
  KLYBITE_ACCOUNTS       "true" turns these routes on. Off by default, so they answer 404
  KLYBITE_WEB_URL        web app base URL, used in email links (default http://localhost:3001)
  KLYBITE_WEB_ORIGINS    comma list of sites allowed to call these routes (default the web URL)
  KLYBITE_COOKIE_SECURE  "false" only for local http development (default true)
  KLYBITE_COOKIE_DOMAIN  for example ".klybite.com" to share the cookie across subdomains
"""

from __future__ import annotations

import hashlib
import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

import asyncpg
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, StringConstraints
from starlette.concurrency import run_in_threadpool

from klybite import mail
from klybite.api import models as m
from klybite.api.v1 import Conn

COOKIE = "klybite_session"
SESSION_TTL = timedelta(days=30)
SESSION_REFRESH = timedelta(days=1)  # extend a session at most once a day
VERIFY_TTL = timedelta(hours=48)
RESET_TTL = timedelta(hours=1)
MAX_FAILED_LOGINS = 10
LOCK_TIME = timedelta(minutes=15)
EMAILS_PER_DAY = 5  # per account and purpose. Resend's free tier is 100 a day in total
EMAIL_GAP = timedelta(seconds=60)

BAD_LOGIN = "That username or password isn't right"
BAD_LINK = "This link is invalid or has expired. Ask for a new one"

_hasher = PasswordHasher()  # argon2id with the library's recommended cost
_DUMMY_HASH = _hasher.hash("klybite timing guard")


# --- settings -----------------------------------------------------------------------------


def accounts_on() -> None:
    """Runs before every account route. The site has no sign-in yet, so a server that doesn't
    ask for accounts never takes an email or a password."""
    if os.environ.get("KLYBITE_ACCOUNTS", "").lower() != "true":
        raise HTTPException(404, "Accounts aren't open yet")


def web_url() -> str:
    return os.environ.get("KLYBITE_WEB_URL", "http://localhost:3001").rstrip("/")


def web_origins() -> list[str]:
    raw = os.environ.get("KLYBITE_WEB_ORIGINS") or web_url()
    return sorted({o.strip().rstrip("/") for o in raw.split(",") if o.strip()})


def _cookie_args() -> dict:
    return {
        "httponly": True,
        "secure": os.environ.get("KLYBITE_COOKIE_SECURE", "true").lower() != "false",
        "samesite": "lax",
        "domain": os.environ.get("KLYBITE_COOKIE_DOMAIN") or None,
        "path": "/",
    }


# --- models -------------------------------------------------------------------------------

Username = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9_]{3,30}$")]
EmailAddr = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    ),
]
NewPassword = Annotated[str, StringConstraints(min_length=10, max_length=128)]


class SignUp(BaseModel):
    username: Username
    email: EmailAddr
    password: NewPassword


class SignIn(BaseModel):
    login: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=254)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class EmailToken(BaseModel):
    token: Annotated[str, StringConstraints(min_length=10, max_length=100)]


class ForgotPassword(BaseModel):
    email: EmailAddr


class ResetPassword(BaseModel):
    token: Annotated[str, StringConstraints(min_length=10, max_length=100)]
    password: NewPassword


class User(BaseModel):
    id: UUID
    username: str
    email: str
    email_verified: bool
    created_at: datetime


class UserEnvelope(BaseModel):
    data: User


# --- helpers ------------------------------------------------------------------------------


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


def _same_origin(request: Request) -> None:
    """Refuse account changes posted from other sites. Browsers always send Origin on
    cross-site posts. Requests without one (curl, a server) are let through."""
    origin = request.headers.get("origin")
    if origin and origin.rstrip("/") not in web_origins():
        raise HTTPException(403, "Requests from this site aren't allowed")


def get_mailer(request: Request) -> mail.Mailer:
    return getattr(request.app.state, "mailer", None) or mail.from_env()


Mailer = Annotated[mail.Mailer, Depends(get_mailer)]
SameOrigin = [Depends(_same_origin)]

router = APIRouter(
    prefix="/v1/auth",
    tags=["auth"],
    dependencies=[Depends(_no_store)],
    responses={422: {"model": m.Problem}},
)


def _token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


async def _hash_password(password: str) -> str:
    return await run_in_threadpool(_hasher.hash, password)


async def _password_ok(stored: str, password: str) -> bool:
    try:
        return await run_in_threadpool(_hasher.verify, stored, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def _user(r: asyncpg.Record) -> dict:
    return {
        "id": r["id"],
        "username": r["username"],
        "email": r["email"],
        "email_verified": r["email_verified_at"] is not None,
        "created_at": r["created_at"],
    }


async def _start_session(conn: asyncpg.Connection, response: Response, user_id: UUID) -> None:
    token = secrets.token_urlsafe(32)
    await conn.execute(
        "insert into user_session (user_id, token_hash, expires_at) "
        "values ($1, $2, now() + $3::interval)",
        user_id,
        _token_hash(token),
        SESSION_TTL,
    )
    response.set_cookie(COOKIE, token, max_age=int(SESSION_TTL.total_seconds()), **_cookie_args())


async def _send_link(
    conn: asyncpg.Connection,
    background: BackgroundTasks,
    mailer: mail.Mailer,
    user: asyncpg.Record,
    purpose: str,
) -> bool:
    """Email a one-time link. Throttled per account so nobody can drain the mail quota."""
    recent = await conn.fetchrow(
        "select count(*) as n, max(created_at) as last from user_email_token "
        "where user_id = $1 and purpose = $2 and created_at > now() - interval '1 day'",
        user["id"],
        purpose,
    )
    if recent["n"] >= EMAILS_PER_DAY or (
        recent["last"] is not None and recent["last"] > datetime.now(UTC) - EMAIL_GAP
    ):
        return False
    token = secrets.token_urlsafe(32)
    ttl = VERIFY_TTL if purpose == "verify_email" else RESET_TTL
    await conn.execute(
        "insert into user_email_token (user_id, purpose, email, token_hash, expires_at) "
        "values ($1, $2, $3, $4, now() + $5::interval)",
        user["id"],
        purpose,
        user["email"],
        _token_hash(token),
        ttl,
    )
    # The token goes after "#" so it never reaches a server log or a Referer header.
    if purpose == "verify_email":
        email = mail.Email(
            to=user["email"],
            subject="Confirm your email for Klybite",
            text=(
                f"Hi {user['username']},\n\n"
                "Confirm your email for Klybite by opening this link:\n"
                f"{web_url()}/verify-email#token={token}\n\n"
                "The link works for 48 hours. If you didn't sign up, you can ignore this email.\n"
            ),
        )
    else:
        email = mail.Email(
            to=user["email"],
            subject="Reset your Klybite password",
            text=(
                f"Hi {user['username']},\n\n"
                "Someone asked to reset the password for your Klybite account. "
                "To pick a new one, open this link:\n"
                f"{web_url()}/reset-password#token={token}\n\n"
                "The link works for 1 hour. If it wasn't you, you can ignore this email. "
                "Your password stays the same.\n"
            ),
        )
    background.add_task(mailer.send, email)
    return True


async def _use_token(conn: asyncpg.Connection, token: str, purpose: str) -> asyncpg.Record:
    row = await conn.fetchrow(
        "update user_email_token set used_at = now() "
        "where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now() "
        "returning user_id, email",
        _token_hash(token),
        purpose,
    )
    if row is None:
        raise HTTPException(400, BAD_LINK)
    return row


async def current_user(conn: Conn, request: Request, response: Response) -> asyncpg.Record | None:
    """The signed-in user, or None. Extends the session when it's in use."""
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    row = await conn.fetchrow(
        "select s.id as session_id, s.last_used_at, u.* from user_session s "
        "join app_user u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()",
        _token_hash(token),
    )
    if row is None:
        return None
    if row["last_used_at"] < datetime.now(UTC) - SESSION_REFRESH:
        await conn.execute(
            "update user_session set last_used_at = now(), expires_at = now() + $2::interval "
            "where id = $1",
            row["session_id"],
            SESSION_TTL,
        )
        response.set_cookie(
            COOKIE, token, max_age=int(SESSION_TTL.total_seconds()), **_cookie_args()
        )
    return row


async def require_user(user: Annotated[asyncpg.Record | None, Depends(current_user)]):
    if user is None:
        raise HTTPException(401, "Sign in first")
    return user


SignedIn = Annotated[asyncpg.Record, Depends(require_user)]


# --- routes -------------------------------------------------------------------------------


@router.post(
    "/register",
    status_code=201,
    response_model=UserEnvelope,
    dependencies=SameOrigin,
    responses={409: {"model": m.Problem}},
)
async def register(
    body: SignUp, conn: Conn, response: Response, background: BackgroundTasks, mailer: Mailer
) -> dict:
    """Create an account and sign in. A link to confirm the email is sent right away."""
    password_hash = await _hash_password(body.password)
    try:
        async with conn.transaction():
            user = await conn.fetchrow(
                "insert into app_user (username, email, password_hash) values ($1, $2, $3) "
                "returning *",
                body.username,
                body.email,
                password_hash,
            )
    except asyncpg.UniqueViolationError as e:
        if e.constraint_name == "app_user_email_key":
            raise HTTPException(
                409, "There's already an account with that email. Try signing in"
            ) from None
        raise HTTPException(409, "That username is taken") from None
    await _start_session(conn, response, user["id"])
    await _send_link(conn, background, mailer, user, "verify_email")
    return {"data": _user(user)}


@router.post(
    "/login",
    response_model=UserEnvelope,
    dependencies=SameOrigin,
    responses={401: {"model": m.Problem}, 429: {"model": m.Problem}},
)
async def login(body: SignIn, conn: Conn, response: Response) -> dict:
    """Sign in with a username or email and a password."""
    column = "email" if "@" in body.login else "lower(username)"
    user = await conn.fetchrow(f"select * from app_user where {column} = lower($1)", body.login)
    if user is None:
        await _password_ok(_DUMMY_HASH, body.password)  # same timing as a real check
        raise HTTPException(401, BAD_LOGIN)
    if user["locked_until"] is not None and user["locked_until"] > datetime.now(UTC):
        raise HTTPException(429, "Too many tries. Wait 15 minutes and try again")
    if not await _password_ok(user["password_hash"], body.password):
        await conn.execute(
            """
            update app_user set
              locked_until = case when failed_logins + 1 >= $2 then now() + $3::interval end,
              failed_logins = case when failed_logins + 1 >= $2 then 0 else failed_logins + 1 end
            where id = $1
            """,
            user["id"],
            MAX_FAILED_LOGINS,
            LOCK_TIME,
        )
        raise HTTPException(401, BAD_LOGIN)
    new_hash = None
    if _hasher.check_needs_rehash(user["password_hash"]):
        new_hash = await _hash_password(body.password)
    await conn.execute(
        "update app_user set failed_logins = 0, locked_until = null, "
        "password_hash = coalesce($2, password_hash) where id = $1",
        user["id"],
        new_hash,
    )
    await conn.execute(
        "delete from user_session where user_id = $1 and expires_at <= now()", user["id"]
    )
    await _start_session(conn, response, user["id"])
    return {"data": _user(user)}


@router.post("/logout", status_code=204, dependencies=SameOrigin)
async def logout(conn: Conn, request: Request, response: Response) -> None:
    """Sign out on this browser."""
    token = request.cookies.get(COOKIE)
    if token:
        await conn.execute("delete from user_session where token_hash = $1", _token_hash(token))
    response.delete_cookie(COOKIE, **_cookie_args())


@router.get("/me", response_model=UserEnvelope, responses={401: {"model": m.Problem}})
async def me(user: SignedIn) -> dict:
    """The signed-in user. 401 when signed out."""
    return {"data": _user(user)}


@router.post(
    "/verify-email",
    response_model=UserEnvelope,
    dependencies=SameOrigin,
    responses={400: {"model": m.Problem}},
)
async def verify_email(body: EmailToken, conn: Conn) -> dict:
    """Confirm an email with the token from the link. Works without being signed in."""
    used = await _use_token(conn, body.token, "verify_email")
    user = await conn.fetchrow(
        "update app_user set email_verified_at = coalesce(email_verified_at, now()) "
        "where id = $1 and email = $2 returning *",
        used["user_id"],
        used["email"],
    )
    if user is None:  # the account's email changed since the link was sent
        raise HTTPException(400, BAD_LINK)
    return {"data": _user(user)}


@router.post(
    "/resend-verification",
    status_code=204,
    dependencies=SameOrigin,
    responses={401: {"model": m.Problem}},
)
async def resend_verification(
    user: SignedIn, conn: Conn, background: BackgroundTasks, mailer: Mailer
) -> None:
    """Send the confirmation link again. Quietly does nothing if it was sent in the last
    minute, or 5 times today."""
    if user["email_verified_at"] is None:
        await _send_link(conn, background, mailer, user, "verify_email")


@router.post("/forgot-password", status_code=204, dependencies=SameOrigin)
async def forgot_password(
    body: ForgotPassword, conn: Conn, background: BackgroundTasks, mailer: Mailer
) -> None:
    """Email a reset link. Always answers the same way, so it doesn't reveal who has an
    account."""
    user = await conn.fetchrow("select * from app_user where email = $1", body.email)
    if user is not None:
        await _send_link(conn, background, mailer, user, "reset_password")


@router.post(
    "/reset-password",
    response_model=UserEnvelope,
    dependencies=SameOrigin,
    responses={400: {"model": m.Problem}},
)
async def reset_password(body: ResetPassword, conn: Conn, response: Response) -> dict:
    """Set a new password with the token from the reset link. Signs out every other
    browser and signs in this one."""
    password_hash = await _hash_password(body.password)
    async with conn.transaction():
        used = await _use_token(conn, body.token, "reset_password")
        user = await conn.fetchrow(
            """
            update app_user set password_hash = $3, failed_logins = 0, locked_until = null,
              email_verified_at = coalesce(email_verified_at, now())
            where id = $1 and email = $2 returning *
            """,
            used["user_id"],
            used["email"],
            password_hash,
        )
        if user is None:
            raise HTTPException(400, BAD_LINK)
        await conn.execute(
            "update user_email_token set used_at = now() "
            "where user_id = $1 and purpose = 'reset_password' and used_at is null",
            user["id"],
        )
        await conn.execute("delete from user_session where user_id = $1", user["id"])
    await _start_session(conn, response, user["id"])
    return {"data": _user(user)}
