FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.8.0 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY klybite ./klybite
RUN uv sync --locked --no-dev

# Fixed uid so the host's data folders can be given to it (see documentation/self-hosting.md)
RUN useradd --system --uid 10001 --no-create-home app \
    && mkdir -p /data/raw /data/export && chown app /data/raw /data/export
ENV KLYBITE_RAW_DIR=/data/raw
USER app

EXPOSE 8000
CMD ["uvicorn", "klybite.api.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
