#!/bin/sh
# Starts the API. With KLYBITE_MIGRATE=true it applies new migrations first, so a server that
# updates its images by itself never runs new code on an old database. If a migration fails, the
# API doesn't start.
set -e

if [ "$KLYBITE_MIGRATE" = "true" ]; then
  HOME=/tmp supabase db push --remote="$DATABASE_URL" --yes
fi

exec uvicorn klybite.api.main:app --host 0.0.0.0 --port 8000 --proxy-headers "$@"
