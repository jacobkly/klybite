# The API and the ingest job. Build from the repo root, since the migrations live there:
#   docker build -f backend/Dockerfile .

# The Supabase CLI applies the migrations. It's one binary, so Node stays out of the image.
FROM node:24-slim AS supabase
WORKDIR /cli
RUN npm install --no-audit --no-fund supabase@3.2.0 \
    && cp node_modules/@supabase/cli-linux-*/bin/supabase /usr/local/bin/supabase

FROM python:3.12-slim

# Reads the few inspection reports that are pictures (klybite/ingest/pdf.py)
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.8.0 /uv /bin/uv
COPY --from=supabase /usr/local/bin/supabase /usr/local/bin/supabase

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app

COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY backend/klybite ./klybite
RUN uv sync --locked --no-dev

COPY supabase ./supabase
COPY --chmod=755 backend/start.sh ./start.sh

# Fixed uid so the host's data folders can be given to it (see documentation/self-hosting.md)
RUN useradd --system --uid 10001 --no-create-home app \
    && mkdir -p /data/raw /data/export && chown app /data/raw /data/export
ENV KLYBITE_RAW_DIR=/data/raw
# Show each county's result in the log right away, not when the whole job ends
ENV PYTHONUNBUFFERED=1

# Recorded on every ingest run. The published image sets it to its commit.
ARG KLYBITE_CODE_VERSION=dev
ENV KLYBITE_CODE_VERSION=$KLYBITE_CODE_VERSION
USER app

EXPOSE 8000
CMD ["./start.sh"]
