from contextlib import asynccontextmanager
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from klybite import __version__
from klybite.api import areas, chains, derived, v1, violations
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
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"])
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.include_router(v1.router)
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
