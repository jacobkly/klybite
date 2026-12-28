from contextlib import asynccontextmanager
from http import HTTPStatus

from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from klybite import __version__
from klybite.api import areas, auth, chains, derived, v1, violations
from klybite.api.cache import ResponseCache
from klybite.api.db import open_pool


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.pool = await open_pool()
    try:
        yield
    finally:
        if app.state.pool is not None:
            await app.state.pool.close()


app = FastAPI(
    title="Klybite API",
    version=__version__,
    description=(
        "Restaurant health inspection ratings. Official results plus an open, standardized "
        "rating. Free to use. Please show the attribution from `meta.attribution` and link "
        "people to the official record."
    ),
    lifespan=lifespan,
)


class Cors:
    """Public data can be read from any site. Account routes use a cookie, so only the
    Klybite web app (KLYBITE_WEB_ORIGINS) may call them with credentials.

    Public responses always carry the same header, whether or not the request had an Origin.
    A shared cache like Cloudflare keeps one copy for everyone, so it can't depend on that."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.preflight = CORSMiddleware(app, allow_origins=["*"], allow_methods=["GET"])
        self.account = CORSMiddleware(
            app,
            allow_origins=auth.web_origins(),
            allow_methods=["GET", "POST"],
            allow_headers=["content-type"],
            allow_credentials=True,
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"].startswith(auth.router.prefix):
            await self.account(scope, receive, send)
            return
        if scope["type"] == "http" and scope["method"] == "OPTIONS":
            if "access-control-request-method" in Headers(scope=scope):
                await self.preflight(scope, receive, send)
                return

        async def send_public(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Access-Control-Allow-Origin"] = "*"
            await send(message)

        await self.app(scope, receive, send_public)


# Added inside out: a request passes Cors, then gzip, then the cache.
app.add_middleware(ResponseCache)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(Cors)
app.include_router(v1.router)
app.include_router(auth.router, dependencies=[Depends(auth.accounts_on)])
app.include_router(derived.router)
app.include_router(chains.router)
app.include_router(areas.router)
app.include_router(violations.router)


def problem(status: int, detail: str | None, **extra) -> JSONResponse:
    body = {"type": "about:blank", "title": HTTPStatus(status).phrase, "status": status}
    if detail is not None:
        body["detail"] = detail
    return JSONResponse(
        jsonable_encoder(body | extra), status_code=status, media_type="application/problem+json"
    )


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
    return problem(exc.status_code, str(exc.detail) if exc.detail else None)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    errors = [{"loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]
    return problem(422, "Some parameters are missing or invalid", errors=errors)


@app.get("/health", tags=["meta"])
async def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}
