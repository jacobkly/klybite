# Klybite backend

Rules for the API and the ingest pipeline. The root [CLAUDE.md](../CLAUDE.md) still applies, especially its data rules.

## Layout

```
klybite/api/      FastAPI read API, plus auth
klybite/ingest/   fetch, store raw, stage, normalize, geocode
klybite/ratings/  rating engines, official and Klybite
klybite/content/  violation explanations
tests/            unit tests, plus database tests that need DATABASE_URL
```

## Commands

```sh
uv sync
uv run pytest
uv run ruff check . && uv run ruff format .
uv run klybite-ingest run --all     # pull every source
uv run klybite-ingest openapi       # rewrite documentation/api/openapi.json
uv run klybite-ingest samples       # rebuild documentation/api/samples
```

Database tests skip without `DATABASE_URL`, so a green run without it doesn't cover them.

## When the API changes

- Run `openapi` and `samples` again and commit the result. A test fails if the OpenAPI file falls behind the code, and the web app builds its types and tests from both.
- King County GIS coordinates can't be republished. Keep them out of the samples and the bulk exports.
- Lists need a full sort order, down to the public ID. Ties that flip between requests break caching and paging.
