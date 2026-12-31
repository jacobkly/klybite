# Klybite

Guide for AI coding agents (Claude Code and others) working in this repo. Humans should start with the README.

## Goal

A free, open and transparent health inspection rating for every restaurant in America. Klybite collects public inspection records, standardizes them, and shows them on a map that's easy to read. The raw records are free. The value Klybite adds is collecting, cleaning, standardizing, keeping it fresh, and explaining it well.

We start with Washington counties and add them one at a time. King County was the first.

## Layout

```
backend/
  klybite/api/      FastAPI read API
  klybite/ingest/   pipeline: fetch, store raw, stage, normalize, rate
  tests/
supabase/
  migrations/       plain SQL migrations, applied with the Supabase CLI
frontend/           Next.js + TypeScript web app
documentation/      public docs: methodology, data sources, adding a jurisdiction, self-hosting
docker-compose.yml  local Postgres/PostGIS plus the API
```

Each half has its own guide: `backend/CLAUDE.md` and `frontend/CLAUDE.md`. Those two and this file are the only agent files we keep.

## Commands

```sh
docker compose up -d db            # local Postgres/PostGIS on :5433
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose up --build          # api on :8000
npx supabase@3.2.0 migration new <name>   # new migration file

cd backend
uv sync                            # install
uv run pytest                      # tests (db tests need DATABASE_URL)
uv run ruff check . && uv run ruff format .
```

CI applies the migrations to a fresh PostGIS, then runs ruff and pytest on every push and pull request. Keep it green.

Migrations are append-only. Never edit one that has been applied anywhere. Write a new one. Every new table gets `created_at`, `updated_at`, an `updated_at` trigger and row level security. If the API or the ingest job uses it, it also needs a grant and a policy for `klybite_api` or `klybite_ingest`.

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
- **Every county gets a border.** When you add a county, always add it to `JURISDICTIONS` in `backend/klybite/ingest/boundaries.py`. The next run loads its border. Check that it shows on the map before calling the county done.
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
