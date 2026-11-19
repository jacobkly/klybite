# Klybite

Guide for AI coding agents (Claude Code and others) working in this repo. Humans should start with the README.

## Goal

A free, open and transparent health inspection rating for every restaurant in America. Klybite collects public inspection records, standardizes them, and shows them on a map that's easy to read. The raw records are free. The value Klybite adds is collecting, cleaning, standardizing, keeping it fresh, and explaining it well.

We start with King County, Washington and add jurisdictions one at a time.

## Layout

```
backend/
  klybite/api/      FastAPI read API
  klybite/ingest/   pipeline: fetch, store raw, stage, normalize, rate
  db/migrations/    plain SQL migrations
  tests/
frontend/           Next.js + TypeScript web app (not started)
docker-compose.yml  local Postgres/PostGIS plus the API
```

## Commands

```sh
docker compose up --build          # local db + api on :8000

cd backend
uv sync                            # install
uv run pytest                      # tests
uv run ruff check . && uv run ruff format .
```

CI runs ruff and pytest on every push and pull request. Keep it green.

## Data rules

These are the core promises of the project. Don't break them.

- **Never alter official inspection results.** Store and show the health department's own result and rating exactly as published, next to anything Klybite derives.
- **Keep attribution and provenance.** Every record keeps its source, and every derived value should be traceable back to the inputs that produced it.
- **Respect sources.** Use official APIs where they exist. Follow each source's terms of use, robots.txt and rate limits.
- **Government data only by default.** Don't add a non-government data source (OSM tags, review sites, scraped menus) without maintainer approval. They bring license obligations.
- **Hide, don't guess.** If a score and its violation details are both missing, show nothing rather than making something up.
- **Stable public IDs.** Once an establishment's public ID is published it never changes. Outside users store them.
- **AI-written text is a draft.** Plain-language violation explanations drafted by a model stay marked as drafts until a maintainer approves them.
- **Open methods.** Rating formulas live in code and in the methodology docs. No hidden weights.

## Engineering rules

- **Free to run.** The project runs on free tiers and a self-hosted server. Don't add a paid service, and flag it early if a free tier limit is close.
- **Portable Postgres.** Plain SQL, asyncpg, no vendor-only database features. The database must be rebuildable from a fresh ingest.
- **Idempotent ingest.** Running the pipeline twice on the same input changes nothing.
- **No secrets in the repo.** Use environment variables locally and CI secrets in Actions. `.env.example` lists what's needed.
- **No ads, tracking or analytics** without maintainer approval.
- **Keep it lean.** Prefer the simplest thing that works. Don't add frameworks, layers or infrastructure without a clear reason.
- **Tests with changes.** New logic comes with tests. Ingest and rating changes come with fixture-based tests.

## Writing user-facing copy

Plain, friendly and human. Short sentences. No em dashes or semicolons in app copy. Don't oversell a rating, and always point people to the official record.

## Git

- Conventional commits, lowercase, imperative: `type(scope): subject`, for example `feat(ingest): add king county socrata adapter`.
- Small changes get a one-line message. Larger ones add a blank line and a short body with the details.
- One logical change per commit.
- When several agents work at once, each one gets its own git worktree and branch. Never share a checkout.
