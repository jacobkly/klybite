# Self-hosting

Klybite runs on one machine with Docker: the web app, the API, Postgres and a daily ingest job. It costs nothing beyond the machine and a domain.

There are no backups on purpose. The inspection data can be rebuilt from the public sources with a fresh ingest.

This page is for a server. To work on the code, see [run it locally](../README.md#run-it-locally).

## What runs

| Service | What it does | Memory limit |
| --- | --- | --- |
| `klybite-web` | The Next.js web app on port 3000 | 512 MB |
| `klybite-api` | The read API on port 8000. Applies new migrations when it starts | 512 MB |
| `klybite-db` | Postgres 17 with PostGIS. Only the API and the ingest job can reach it. See [the database](#the-database) | 1 GB |
| `klybite-ingest` | One pipeline pass, then exits. Fetches, normalizes, geocodes, rates and rebuilds the exports | 2 GB |

No service opens a port on the machine. A [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) reaches the web app and the API over a Docker network called `edge`.

## How updates get there

1. A push to `main` runs the tests in GitHub Actions.
2. If they pass, it builds two images, `ghcr.io/jacobkly/klybite-web` and `ghcr.io/jacobkly/klybite-api`, tagged `latest` and `sha-<commit>`.
3. [Watchtower](https://containrrr.dev/watchtower/) on the server sees the new `latest` and restarts the web app and the API with it.

In a fork the images go to your own account. Change the image names in `deploy/docker-compose.yml` to match, and set the repository variables `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_KLYBITE_API_URL` (under Settings, Secrets and variables, Actions) to your own addresses. They're built into the web app, so changing one needs a new build.

## Setup

You need Docker with Compose, a domain on Cloudflare, and a tunnel and Watchtower running on a Docker network called `edge`. One of each is enough for every app on the server. Watchtower needs `--label-enable`, so it only touches apps that ask for it. If the network doesn't exist yet:

```sh
docker network create edge
```

1. **Make the images public.** New packages on GitHub start out private. Open each one under your profile's Packages tab, then Package settings, Change visibility, Public.

2. **Put two files on the server.** Copy [`deploy/docker-compose.yml`](../deploy/docker-compose.yml) into a folder like `/srv/klybite`, and [`deploy/.env.example`](../deploy/.env.example) next to it as `.env`.

3. **Pick three database passwords.** Run this in that folder. It fills in the three passwords in `.env` with random ones and makes the file readable only by you:

   ```sh
   for name in POSTGRES_PASSWORD KLYBITE_API_PASSWORD KLYBITE_INGEST_PASSWORD; do
     sed -i "s/^$name=$/$name=$(openssl rand -hex 24)/" .env
   done
   chmod 600 .env
   ```

   `SOCRATA_APP_TOKEN` is optional and only raises a rate limit.

4. **Start it.**

   ```sh
   docker compose pull
   docker compose up -d
   docker compose logs klybite-api
   ```

   The log should list the migrations, then the two database logins, and end with `Uvicorn running`.

5. **Load the data.** Do this before the site is public, or visitors find it empty.

   ```sh
   docker compose run --rm -T klybite-ingest klybite-ingest boundaries us-wa-king
   docker compose run --rm -T klybite-ingest klybite-ingest run us-wa-king-socrata-r878 us-wa-king-socrata-vbyt
   ```

   This fetches all of King County and geocodes every address, so it takes a while. If it stops, run it again.

   Then load the rest:

   ```sh
   docker compose run --rm -T klybite-ingest klybite-ingest boundaries us-wa-snohomish
   docker compose run --rm -T klybite-ingest
   ```

   Snohomish County has no download and is read slowly on purpose, so its first load takes several hours. The site can go public without it. If it stops, run it again and it picks up where it left off.

6. **Add the addresses.** In the Cloudflare dashboard, open the tunnel and add two public hostnames:

   | Hostname | Service |
   | --- | --- |
   | `klybite.com` | `http://klybite-web:3000` |
   | `api.klybite.com` | `http://klybite-api:8000` |

7. **Check the zone's settings.** Turn on Always Use HTTPS. Turn off these two:

   - **Email Address Obfuscation.** It rewrites the contact address inside the page, which breaks it.
   - **Web Analytics.** Klybite doesn't track visitors, and the privacy page says so. The site's security headers block the script too.

8. **Add the [cache rule](#caching).**

## The database

Postgres runs next to the API on the same machine. You don't install it or create any tables. The image makes an empty database on its first start, and the API fills in the tables from `supabase/migrations` before it takes a request. After that, every update that has a new migration applies it the same way.

**Who can reach it.** Nobody outside the machine. It has no port, it isn't on the network the tunnel uses, and its own network has no way out to the internet.

**Who can do what.** There are three logins, each with its own password in `.env`:

| Login | Used by | Can do |
| --- | --- | --- |
| `klybite` | Start-up only, to apply migrations | Everything. It owns the database |
| `klybite_api` | The API | Read what the site shows. It can't change inspection data or read the raw records |
| `klybite_ingest` | The daily job | Read and write inspection data. It can't see accounts |

The API drops the owner's password before it starts answering, so a bug in it can't be used to change or delete inspection data. The rights are in the `server_logins` migration, and a test fails if a new table is left out.

**If a migration fails.** Postgres undoes all of that migration and the API doesn't start, so the site's data stops loading until it's fixed. The error is in `docker compose logs klybite-api`. Go back to the last good version as [described below](#going-back-to-an-older-version), then push a fix.

**Looking inside.** From the folder with the compose file:

```sh
docker compose exec klybite-db psql -U klybite
```

**Changing a password.** For `KLYBITE_API_PASSWORD` or `KLYBITE_INGEST_PASSWORD`, edit `.env` and run `docker compose up -d`. Postgres only reads `POSTGRES_PASSWORD` the first time it starts, so for that one set it in Postgres first with `\password klybite` in the command above, then edit `.env` and run `docker compose up -d`.

**Updating Postgres.** Watchtower leaves the database alone, so it never restarts by surprise. Every month or two, when no ingest is running:

```sh
docker compose pull klybite-db
docker compose up -d
```

That gets security fixes within Postgres 17. Don't change the `17` in the image name. A new major version can't read the old files, so moving up means [starting over](#starting-over) with the new image.

## Daily ingest

Run it with cron (`crontab -e`), at 4 and 8 in the morning Pacific time:

```cron
0 4,8 * * * cd /srv/klybite && flock -n /tmp/klybite-ingest.lock docker compose run --rm -T klybite-ingest >> "$HOME/klybite-ingest.log" 2>&1
```

King County publishes at about 7:15 a.m. Pacific, so the 8:00 run has that day's data on the site the same morning. The 4:00 run does the slow weekly pulls while it's quiet. Cron uses the server's own time zone, which `timedatectl` shows, so change the hours if it isn't Pacific.

One job covers every county. King County is checked on every run and downloaded when it changes. A county with no download, like Snohomish, is pulled once a week, and the other runs only rebuild its ratings. A normal run takes a minute or two, and one with a weekly pull about an hour. `flock` skips a run while the last one is still going. Runs are idempotent, so a missed one does no harm.

A county that turns us away pauses itself. [How we pull from a source](data-sources.md#how-we-pull-from-a-source) has the rules and the commands to pause and resume one. A county that isn't loaded doesn't show up on the site.

## Caching

The data changes about once a day, so most requests never need to reach Postgres.

- **In the API.** Public responses are kept in memory (up to 64 MB) and are fresh for 5 minutes. For an hour after that the old copy is served right away while one request refreshes it, so after an ingest a page can be out of date for its first visitor. Restarting the API clears it. The `X-Klybite-Cache` header says `hit`, `stale` or `miss`.
- **In the web app.** Pages reuse the API's answers for 5 minutes.
- **In browsers and at Cloudflare.** Responses send `Cache-Control: public, max-age=300, stale-while-revalidate=3600` and an `ETag`. So a browser can show a copy up to about an hour old while it gets the new one. When the data hasn't changed, a repeat request gets an empty `304`.

Account routes and `/v1/status` are never cached.

Cloudflare [doesn't cache JSON by default](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Without a rule, every request still goes over your home connection. Add one [Cache Rule](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/):

1. Match this expression, with your own hostname:

   ```
   http.host eq "api.klybite.com"
   and starts_with(http.request.uri.path, "/v1/")
   and not starts_with(http.request.uri.path, "/v1/auth")
   and http.request.uri.path ne "/v1/status"
   ```

2. Set it to eligible for cache, with an edge TTL that follows the origin's `Cache-Control` header.
3. Set the browser TTL in the same rule to respect the origin. Otherwise Cloudflare's own default can tell browsers to keep a response for 4 hours, and people see old data, or an empty map if they visited before the first load.

To check it, request `/v1/violation-codes` twice. The second response should say `cf-cache-status: HIT`. `DYNAMIC` means the rule isn't matching.

## Going back to an older version

Every build keeps its `sha-` tag. Set the image in `docker-compose.yml` to the one you want, for example `ghcr.io/jacobkly/klybite-web:sha-1a2b3c4`, and run `docker compose up -d`. Watchtower leaves it there until you change it back to `latest`.

For the API, also set `KLYBITE_MIGRATE` to `"false"`. An older image doesn't know about newer migrations and won't start if it's asked to apply them. The API keeps its own login either way. Migrations only add things, so an older API can usually run on a newer database.

## Monitoring

- `GET /health` answers when the API is up.
- `GET /v1/status` returns `ok: false` when a source is stale (no new data within its expected interval), was never loaded, or its last run failed. It stays `false` while Snohomish County isn't loaded, so look at the source you care about in the list. A run marked `partial` means the ratings check against the official grades came in low and needs a look.

Each service keeps at most 30 MB of logs. The API and the web app don't log who asked for what, and the privacy page says so. Keep it that way, or change both.

## Starting over

Since everything comes from public sources, the fix for a broken database is to rebuild it. List the volumes first, since the names start with your folder's name:

```sh
docker compose down
docker volume ls --filter name=pgdata
docker volume rm klybite_pgdata
docker compose up -d
```

Then load the data again as in step 5. The geocode cache lives in the database, so a rebuild geocodes everything again. Keep the `raw` volume. It holds the pages already fetched, so the ingest job doesn't have to ask the county for them twice.

## Accounts

The API can handle accounts, but the site has no sign-in, so they're off. Every `/v1/auth` route answers 404 unless `KLYBITE_ACCOUNTS=true`, and nobody's email or password is ever taken.

If you turn them on: accounts live in the same Postgres. Passwords are hashed with argon2id, and sign-in uses an httpOnly cookie. Emails go through [Resend](https://resend.com). The settings are in [`.env.example`](../.env.example). Accounts can't be rebuilt from public sources, so removing the database deletes them. Update the privacy page first.
