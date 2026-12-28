# Klybite

Restaurant health inspections on a map, easy to read and free for everyone.

Health departments already publish every inspection. It's just hard to find, hard to read, and every county grades differently. Klybite collects those public records, cleans them up, and shows them in one simple app.

> Early days. We're starting with King County, Washington. Snohomish County is built but not live yet.

## What you'll see

- **The official result.** Always shown exactly as the health department published it.
- **A Klybite rating.** One open, standardized tier (A to D) so places in different counties can be compared.
- **Plain-language violations.** What the inspector actually found, without the jargon.
- **Context.** How a place compares to its neighborhood, its chain, and its own history.

Every formula is public and every number links back to its source. See the [methodology](documentation/methodology.md).

## How it's built

| Part | Stack |
| --- | --- |
| Data pipeline | Python, runs daily on a self-hosted server |
| Database | Postgres with PostGIS |
| API | FastAPI in Docker |
| Web app | Next.js and TypeScript, mobile first |
| Map | MapLibre with OpenFreeMap tiles |

```
backend/    API and ingestion pipeline
supabase/   database migrations
frontend/   web app
documentation/   methodology, data sources and guides
```

## Run it locally

You need Docker and Node.

```sh
cp .env.example .env
docker compose up -d db
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose up --build
```

The database listens on port 5433 so it won't clash with a local Postgres.

The API runs at http://localhost:8000. Docs are at http://localhost:8000/docs.

For backend work without Docker, install [uv](https://docs.astral.sh/uv/) and run:

```sh
cd backend
uv sync
uv run pytest
```

Database tests run when `DATABASE_URL` points at a migrated database and skip otherwise.

## Data

Inspection data comes from public health departments and keeps their attribution. King County data is from [data.kingcounty.gov](https://data.kingcounty.gov) and is in the public domain. Snohomish County data is from the [health department's inspection site](https://snohomishonline.envisionconnect.com/#/pa1/search), which states no license, so there's no bulk download of it.

The ratings and everything else Klybite works out are free to reuse under CC BY 4.0, with a link back. The [data sources](documentation/data-sources.md) page lists every source and its terms.

To run your own copy, see [self-hosting](documentation/self-hosting.md). To add a county, see [adding a jurisdiction](documentation/adding-a-jurisdiction.md).

Klybite is not affiliated with any health department. Always check the official record if something looks off.

## Contributing

Issues and ideas are welcome. The project is young, so open an issue before starting anything big.

## License

Code is [Apache 2.0](LICENSE).
