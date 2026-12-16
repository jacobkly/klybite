# Self-hosting

Klybite runs on one machine with Docker. The production setup is a home server with the same `docker-compose.yml` used for local development, the API published through a Cloudflare Tunnel, and the ingest job on a daily timer. It costs nothing beyond the machine.

There are no backups on purpose. The inspection data can be rebuilt from the public sources with a fresh ingest. User accounts are the one exception (see [accounts](#accounts-and-email)).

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
| `DATABASE_URL_DOCKER` | no | The same database as the containers see it. Set it when you change the database password |
| `KLYBITE_DB_PORT` | no | Host port for Postgres. Set it to `127.0.0.1:5433` on a server so only the machine itself can reach it |
| `KLYBITE_API_PORT` | no | Host port for the API. Set it to `127.0.0.1:8000` on a server, so it's only reachable through the tunnel |
| `KLYBITE_RAW_HOST_DIR` | no | Where raw source pages are kept. Default `./data/raw` |
| `KLYBITE_EXPORT_HOST_DIR` | no | Where export zips are written. Default `./data/export` |
| `KLYBITE_CODE_VERSION` | no | Recorded on every run, for example the git commit |
| `RESEND_API_KEY` | for accounts | Sends sign-up and password reset emails. Without it they're printed to the API log |
| `KLYBITE_MAIL_FROM` | for accounts | The sender, an address on a domain verified in Resend |
| `KLYBITE_WEB_URL` | for accounts | The web app's address. Email links point here |
| `KLYBITE_WEB_ORIGINS` | no | Sites allowed to call `/v1/auth`, comma separated. Defaults to `KLYBITE_WEB_URL` |
| `KLYBITE_COOKIE_DOMAIN` | no | Shares the sign-in cookie between the web app and the API, for example `.example.org` |
| `KLYBITE_COOKIE_SECURE` | no | Set to `false` only for local development over plain http |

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

Both start again on their own after a reboot, as long as Docker itself starts with the machine.

Change the default `klybite` password before putting the database on a shared machine, in both `docker-compose.yml` and your connection strings.

## First load

```sh
docker compose run --rm ingest klybite-ingest boundaries us-wa-king
docker compose run --rm ingest klybite-ingest boundaries us-wa-snohomish
docker compose run --rm ingest klybite-ingest run us-wa-king-socrata-r878
docker compose run --rm ingest
```

The third command gets King County's current inspections on the site first. It fetches the whole dataset and geocodes every address, so it takes a while. Later runs fetch it again but only write what changed, which takes about a minute.

The last command loads everything else, and **Snohomish County takes hours the first time**. Its site has no file to download, so the ingest job reads it page by page with a pause between requests. Expect 4 to 6 hours. If it stops, run it again and it picks up where it left off. After that, Snohomish is pulled once a week and only for places that changed.

Let the first load finish before you turn on the daily job below. Two runs at once would hit the county's site twice as fast.

Check the result at http://localhost:8000/v1/status.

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

## Caching

The data changes about once a day, so most requests never need to reach Postgres.

- **In the API.** Public responses are kept in memory (up to 64 MB) and are fresh for 5 minutes. For an hour after that the old copy is served right away while one request refreshes it, so after an ingest a page can be out of date for its first visitor. Restarting the API clears it. The `X-Klybite-Cache` header says `hit`, `stale` or `miss`.
- **In browsers and at Cloudflare.** Responses send `Cache-Control: public, max-age=300, stale-while-revalidate=86400` and an `ETag`. When the data hasn't changed, a repeat request gets an empty `304`.

Account routes and `/v1/status` are never cached.

Cloudflare [doesn't cache JSON by default](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Without a rule, every request still goes over your home connection. Add one [Cache Rule](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/):

1. Match this expression, with your own hostname:

   ```
   http.host eq "api.example.org"
   and starts_with(http.request.uri.path, "/v1/")
   and not starts_with(http.request.uri.path, "/v1/auth")
   and http.request.uri.path ne "/v1/status"
   ```

2. Set it to eligible for cache, with an edge TTL that follows the origin's `Cache-Control` header.

To check it, request `/v1/violation-codes` twice. The second response should say `cf-cache-status: HIT`. `DYNAMIC` means the rule isn't matching.

## Updating

```sh
git pull
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose build ingest api
docker compose up -d api
```

Apply migrations before starting the new API. Migrations are append-only, so this is safe to run every time.

## Accounts and email

Accounts live in the same Postgres as everything else. Passwords are hashed with argon2id, and sign-in uses an httpOnly cookie. Only hashes of session and email tokens are stored.

Emails go through [Resend](https://resend.com). Verify a sending domain there, create an API key just for Klybite and set `RESEND_API_KEY` and `KLYBITE_MAIL_FROM`. The free plan sends 100 emails a day and 3,000 a month across the whole Resend account. Klybite limits each account to one email a minute and 5 a day per kind, so one person can't use up the quota.

Unlike the inspection data, accounts can't be rebuilt from public sources. `docker compose down -v` deletes them.

## Monitoring

`GET /v1/status` returns `ok: false` when a source is stale (no new data within its expected interval) or its last run failed. Point any free uptime checker at it. A run marked `partial` means the ratings check against the official grades came in low and needs a look.

## Starting over

Since everything comes from public sources, the fix for a broken database is to rebuild it:

```sh
docker compose down -v
docker compose up -d db
npx supabase@3.2.0 db push --remote="postgresql://klybite:klybite@localhost:5433/klybite?sslmode=disable" --yes
docker compose run --rm ingest klybite-ingest boundaries us-wa-king
docker compose run --rm ingest klybite-ingest boundaries us-wa-snohomish
docker compose run --rm ingest
```

The geocode cache lives in the database, so a rebuild geocodes everything again. Keep `data/raw` unless you have a reason not to. Snohomish places already fetched are read from there instead of from the county's site.
