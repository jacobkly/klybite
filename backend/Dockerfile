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

RUN useradd --system --no-create-home app \
    && mkdir -p /data/raw && chown app /data/raw
ENV KLYBITE_RAW_DIR=/data/raw
USER app

EXPOSE 8000
CMD ["uvicorn", "klybite.api.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
