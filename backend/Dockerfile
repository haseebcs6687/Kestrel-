# Multi-stage Dockerfile for Kestrel backend API and worker processes
FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim AS builder

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
RUN uv sync --frozen --no-dev --no-editable


FROM python:3.13-slim-bookworm AS runtime

RUN groupadd --gid 10001 kestrel \
    && useradd --uid 10001 --gid 10001 --create-home --shell /usr/sbin/nologin kestrel

WORKDIR /app

COPY --from=builder --chown=kestrel:kestrel /app/.venv /app/.venv
COPY --from=builder --chown=kestrel:kestrel /app/alembic.ini /app/alembic.ini
COPY --from=builder --chown=kestrel:kestrel /app/migrations /app/migrations
COPY --from=builder --chown=kestrel:kestrel /app/app /app/app

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1

USER kestrel

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
