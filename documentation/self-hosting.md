# Self-hosting

Klybite runs on one machine with Docker. The production setup is a home server with the same `docker-compose.yml` used for local development, the API published through a Cloudflare Tunnel, and the ingest job on a daily timer. It costs nothing beyond the machine.

There are no backups on purpose. Everything can be rebuilt from the public sources with a fresh ingest.

## What runs

| Service | What it does |
| --- | --- |
| `db` | Postgres 17 with PostGIS. Never exposed to the internet |
| `api` | The read API on port 8000 (FastAPI, uvicorn) |
| `ingest` | One pipeline pass, then exits. Fetches, normalizes, geocodes, rates and rebuilds the exports |

## Setup

You need Docker with Compose, Node (for the Supabase CLI that applies migrations) and git.

```sh
git clone <repo> klybite && cd klybite
cp .env.example .env
```

Edit `.env`:

| Variable | Needed | What it's for |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres from the host, used by the migration command and local tools |
| `SOCRATA_APP_TOKEN` | no | Raises Socrata rate limits. Free from your profile at data.kingcounty.gov (Developer settings) |
| `KLYBITE_DB_PORT` | no | Host port for Postgres. Set it to `127.0.0.1:5433` on a server so only the machine itself can reach it |
| `KLYBITE_RAW_HOST_DIR` | no | Where raw source pages are kept. Default `./data/raw` |
| `KLYBITE_EXPORT_HOST_DIR` | no | Where export zips are written. Default `./data/export` |
| `KLYBITE_CODE_VERSION` | no | Recorded on every run, for example the git commit |

Never commit `.env`.

The ingest job runs as an unprivileged user with uid 10001. Give it the data folders:

```sh
mkdir -p data/raw data/export
sudo chown -R 10001 data/raw data/export
```

Start the database, apply the migrations and start the API:

```sh
docker compose up -d db
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose up -d --build api
```

Change the default `klybite` password before putting the database on a shared machine, in both `docker-compose.yml` and your connection strings.

## First load

```sh
docker compose run --rm ingest klybite-ingest boundaries us-wa-king
docker compose run --rm ingest
```

The first full run fetches the whole King County dataset and geocodes every address, so it takes a while. Later runs only fetch what changed. Check the result at http://localhost:8000/v1/status.

## Daily ingest

Run the ingest job once a day. With cron:

```cron
30 4 * * * cd /srv/klybite && KLYBITE_CODE_VERSION=$(git rev-parse --short HEAD) docker compose run --rm ingest >> /var/log/klybite-ingest.log 2>&1
```

Or with a systemd timer:

```ini
# /etc/systemd/system/klybite-ingest.service
[Unit]
Description=Klybite ingest

[Service]
Type=oneshot
WorkingDirectory=/srv/klybite
ExecStart=/usr/bin/docker compose run --rm ingest
```

```ini
# /etc/systemd/system/klybite-ingest.timer
[Timer]
OnCalendar=*-*-* 04:30
Persistent=true

[Install]
WantedBy=timers.target
```

```sh
sudo systemctl enable --now klybite-ingest.timer
```

Runs are idempotent, so a missed or doubled run does no harm.

## Publishing the API

A [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) publishes the API without opening ports on your router. Install `cloudflared`, create a tunnel and route a hostname to `http://localhost:8000`. The free plan is enough.

API responses send `Cache-Control: public, max-age=300, stale-while-revalidate=86400`, so Cloudflare can cache them in front of the server.

## Updating

```sh
git pull
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose build ingest api
docker compose up -d api
```

Apply migrations before starting the new API. Migrations are append-only, so this is safe to run every time.

## Monitoring

`GET /v1/status` returns `ok: false` when a source is stale (no new data within its expected interval) or its last run failed. Point any free uptime checker at it. A run marked `partial` means the ratings check against the official grades came in low and needs a look.

## Starting over

Since everything comes from public sources, the fix for a broken database is to rebuild it:

```sh
docker compose down -v
docker compose up -d db
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose run --rm ingest klybite-ingest boundaries us-wa-king
docker compose run --rm ingest
```

The geocode cache lives in the database, so a rebuild geocodes everything again.
