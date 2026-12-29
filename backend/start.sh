#!/bin/sh
# Starts the API. With KLYBITE_MIGRATE=true it first applies new migrations and sets the
# database logins, so a server that updates its images by itself never runs new code on an old
# database. If either fails, the API doesn't start.
set -e

if [ "$KLYBITE_MIGRATE" = "true" ]; then
  : "${KLYBITE_OWNER_URL:?needed to apply migrations}"
  HOME=/tmp supabase db push --remote="$KLYBITE_OWNER_URL" --yes
  DATABASE_URL="$KLYBITE_OWNER_URL" klybite-ingest logins
fi

# The API answers the internet, so it keeps only its own login. The owner's password is gone
# from the process by the time the first request comes in.
unset KLYBITE_OWNER_URL KLYBITE_API_PASSWORD KLYBITE_INGEST_PASSWORD

exec uvicorn klybite.api.main:app --host 0.0.0.0 --port 8000 --proxy-headers "$@"
