# Kestrel AI Control Center

[![CI](https://github.com/haseebcs6687/Kestrel-/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/haseebcs6687/Kestrel-/actions/workflows/ci.yml)

Kestrel AI Control Center is an observability and operations dashboard for LLM-powered applications. It tracks usage, token consumption, cost, latency, errors, provider health, and operational alerts across AI systems, providing engineering teams with centralized visibility and control over their LLM integrations.

**Status: in development — Milestone 12b**

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.0 (sync), Alembic, PostgreSQL, Argon2id, PyJWT |
| **Frontend** | React 19, TypeScript (strict), Vite, Tailwind CSS v4, shadcn/ui, TanStack Query, Apache ECharts |
| **Worker** | Python 3.13, APScheduler, httpx (async outbound) |
| **Infrastructure & Ops** | Docker Compose, Nginx, Prometheus, Grafana, GitHub Actions |
| **Testing** | pytest, Vitest, Testing Library, vitest-axe, Playwright (planned) |

## Project Documentation

- [Engineering Roadmap](docs/ROADMAP.md) — Phased milestone breakdown and architecture philosophy.
- [Product Requirements Document (PRD)](docs/PRD.md) — Product vision, user roles, functional and non-functional requirements.
- [UI & Design System Specification](docs/UI_SPEC.md) — Tokens, WCAG contrast pairs, layout shell, components, and chart conventions.
- [System Architecture](docs/ARCHITECTURE.md) — Process topology, architectural invariants, backend modules, and provider adapter design.
- [Security Architecture & Policies](docs/SECURITY.md) — Authentication architecture, Argon2id, JWT token claims, session rotation, audit logging, and tenant isolation.
- [Database Schema Design](docs/DATABASE_SCHEMA.md) — Catalog of 12 relational tables, conventions, constraints, and Mermaid ERD.
- [Telemetry Ingest API Contract](docs/INGEST_API.md) — Public ingestion endpoint schema, idempotency rules, and privacy guarantees.
- [Model Pricing & Demo Seed Guide](docs/PRICING.md) — Exact `Decimal` cost arithmetic, snapshot/backfill rules, pricing endpoints, and dev-only demo seed CLI.
- [Sending Real Telemetry Data](docs/REAL_DATA_GUIDE.md) — End-to-end setup guide for creating API keys, sending events with `kestrel-client`, pricing models, and verifying `/dashboard`.
- [Analytics API Specification](docs/ANALYTICS.md) — Summary, timeseries, breakdown, latency distribution, and cost-anomaly contracts and semantics.
- [Analytics Performance Report](docs/PERFORMANCE.md) — Empirical 120k/600k benchmarks, EXPLAIN headlines, table sizes, and hardware limitations.
- [Audit Action Catalog](docs/AUDIT_ACTIONS.md) — Exhaustive catalog of recorded `audit_logs` actions, actor/target types, and detail keys.
- [Architecture Decisions (ADRs)](docs/ARCHITECTURE_DECISIONS.md) — Architecture Decision Records documenting key engineering trade-offs.
- [Learning Notes](docs/LEARNING_NOTES.md) — Key conceptual definitions, operational rationale, and interview takeaways.
- [Project Context](docs/PROJECT_CONTEXT.md) — Compact context for agent continuity, environment state, and direct-to-main workflow.
- [Project Status](docs/PROJECT_STATUS.md) — Current milestone status matrix and implementation tracking.
- [Implementation Log](docs/IMPLEMENTATION_LOG.md) — Chronological log of milestones and modifications.
- [TODO](docs/TODO.md) — Remaining planning specs and upcoming milestones.

## Implementation Status

**Implemented**: Repository skeleton, documentation system, Docker Compose PostgreSQL 17 development environment, FastAPI backend skeleton with configuration, structured logging, request-ID middleware, database connection module, `/health` and `/health/ready` probes, database schema design, Alembic migrations (`0001`–`0005`), SQLAlchemy 2.0 `workspaces`, `users`, `refresh_tokens`, canonical `audit_logs`, `api_keys`, `usage_events`, and `model_prices` models, Argon2id password hashing, JWT bearer token authentication, HttpOnly refresh token rotation with reuse detection, `/api/v1/auth/*` (including `/change-password`), user management module (`/api/v1/users*`) with workspace row lock concurrency protection, API key management (`/api/v1/api-keys*`), telemetry ingestion endpoint (`POST /api/v1/ingest/events`) with live pricing snapshots, usage event feed (`GET /api/v1/usage/events`), model pricing, unpriced discovery & backfill endpoints (`/api/v1/pricing/{models,unpriced,backfill}`), workspace analytics API (`/api/v1/analytics/{summary,timeseries,breakdown,latency-distribution,cost-anomalies}`) with `statement_timeout` protection, dev-only deterministic demo seed CLI (`app.cli.seed_demo`) & `_perf` benchmark CLI (`app.cli.measure_analytics`), `/api/v1/audit-logs`, sanitized 422 validation errors omitting submitted inputs, Python client SDK (`sdk/python/` `kestrel-client`) with contract tests against the live backend, Vite + React + TypeScript frontend foundation (`frontend/`) with WCAG AA light/dark tokens, layout shell, base UI/chart components, dev-only `/design-system`, frontend authentication & session management (memory-only access tokens, HttpOnly cookie refresh with single-flight + Web Locks, `/login` & `/register`, route guards, topbar user menu), validated analytics API data layer & Dashboard page (KPI cards, lazy ECharts timeseries, breakdowns, UTC recent events feed, accessible fallback tables), self-service `/api-keys` & `/pricing` setup pages with reveal-once key hygiene and cost backfill, and GitHub Actions CI workflow. Tested with 239 backend tests, 20 SDK tests, and 63 frontend Vitest tests (plus a live contract check against a seeded scratch database).

## Frontend

The Kestrel SPA lives in [`frontend/`](frontend/README.md). It implements memory-only JWT access tokens, `HttpOnly` refresh rotation with single-flight + Web Locks (`X-Kestrel-Client: web`), `/login` and `/register` pages, route guards, user menu, dev-only `/design-system`, the `/dashboard` view backed by `/api/v1/analytics/*` and `/api/v1/usage/events`, and Milestone 12b `/api-keys` and `/pricing` setup pages.

## Running the App

Ensure Docker PostgreSQL is running (`docker compose up -d`) and migrations are applied (`cd backend && uv run alembic upgrade head`), then run both servers:

```bash
# Terminal 1 — FastAPI backend (127.0.0.1:8000)
cd backend
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Vite dev server (127.0.0.1:5173, proxies /api to :8000)
cd frontend
npm run dev
```

Open `http://127.0.0.1:5173`.

## Python Client SDK

The `kestrel-client` SDK lives in [`sdk/python/`](sdk/python/README.md). It provides fail-safe, non-blocking context tracking (`track()`), manual recording (`record()`), provider response usage extractors (`usage_from_openai`, `usage_from_ollama`, `usage_from_gemini`, `estimate_tokens`), bounded background queueing with idempotent retries, and zero prompt/response transmission.

## Continuous Integration

Every push to `main` and pull request triggers automated CI checks defined in [`.github/workflows/ci.yml`](.github/workflows/ci.yml):
1. **Backend (`backend`)**: Runs on Ubuntu with a real PostgreSQL 17 service container. Performs `uv run ruff check .`, `uv run ruff format --check .`, `uv run alembic upgrade head`, `uv run alembic check` (schema drift detection), and `uv run pytest -ra` (239 tests including SDK contract test).
2. **SDK (`sdk`)**: Runs inside `sdk/python/` performing `uv sync --locked`, `uv run ruff check .`, `uv run ruff format --check .`, and `uv run pytest -ra` (20 tests).
3. **Frontend (`frontend`)**: Runs inside `frontend/` (Node 24 from `.nvmrc`) performing `npm ci`, `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test -- --run` (63 tests), and `npm run build`.
4. **Secret Scan (`secrets`)**: Full repository scan using the in-repo script `scripts/secret_scan.py` followed by `gitleaks/gitleaks-action@v3`.
5. **Dependency Audit (`dependency-audit`)**: Exports locked dependencies and runs `pip-audit` via `uvx` (advisory, non-blocking).

### Running Pre-Push Checks Locally
Run the exact quality gate locally before committing or pushing:
```bash
# Frontend checks
cd frontend
npm run lint
npm run format:check
npm run typecheck
npm test -- --run
npm run build
cd ..

# Backend checks
cd backend
uv run ruff check .
uv run ruff format --check .
uv run alembic upgrade head
uv run alembic check
uv run pytest -ra
cd ..

# Repository secret scan
python scripts/secret_scan.py
```

## Local Development

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows with WSL 2 backend)
- [Python 3.13](https://www.python.org/)
- [`uv`](https://docs.astral.sh/uv/) package and tool manager

### Starting the Database
1. Copy the environment template to create your local `.env`:
   ```bash
   cp .env.example .env
   ```
2. In `.env`, set a strong local `POSTGRES_PASSWORD`.
3. Start PostgreSQL in the background:
   ```bash
   docker compose up -d
   ```
4. Verify container health:
   ```bash
   docker compose ps
   ```
5. Stop containers while preserving database data:
   ```bash
   docker compose down
   ```
   > [!WARNING]
   > Running `docker compose down -v` removes the named volume and **permanently deletes** all local database data.

### Database Migrations
1. Apply migrations to the local PostgreSQL database:
   ```bash
   cd backend
   uv run alembic upgrade head
   ```
2. Verify migration state and check for schema drift:
   ```bash
   uv run alembic current
   uv run alembic check
   ```

### Running the Backend API
1. Ensure the PostgreSQL container is running (`docker compose up -d`).
2. Navigate to the backend directory:
   ```bash
   cd backend
   ```
3. Install dependencies using uv:
   ```bash
   uv sync
   ```
4. Start the development server:
   ```bash
   uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
   ```
5. Run tests:
   ```bash
   uv run pytest -v
   ```
