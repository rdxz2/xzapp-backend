# Production image (Cloud Run). docker-compose.yml reuses it for local dev with runserver.
FROM python:3.14-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

# Dependencies first, so code changes reuse this layer
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . /app

# Admin static files, served by WhiteNoise under /api/static/ (settings fall back to a dev key: no DB_HOST here)
RUN python manage.py collectstatic --noinput

EXPOSE 8080

# One process (the Todo SSE broker is in memory), threads for concurrency, no timeout for the SSE stream.
# Migrations run on every start; Cloud Run runs at most one instance.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn xzapp.wsgi --bind 0.0.0.0:${PORT:-8080} --workers 1 --threads 8 --timeout 0"]
