from fastapi import FastAPI

from klybite import __version__

app = FastAPI(
    title="Klybite API",
    version=__version__,
    description=(
        "Restaurant health inspection ratings. Official results plus an open, standardized rating."
    ),
)


@app.get("/health", tags=["meta"])
async def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}
