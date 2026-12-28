# Kestrel AI Control Center

[![CI](https://github.com/haseebcs6687/Kestrel-/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/haseebcs6687/Kestrel-/actions/workflows/ci.yml)

**Kestrel AI Control Center** is an **ingest-API-first LLM observability, cost-monitoring, and operational governance platform with zero prompt or response storage**. Applications emit sanitized token, latency, status, and metadata telemetry via a lightweight fail-safe Python SDK (`kestrel-client`) while Kestrel handles multi-tenant attribution, historical price snapshotting, analytics, upstream provider health probes, threshold alerting, and Prometheus operational monitoring.

---

## Screenshots

Captured from a local run on seeded sample data, signed in as the read-only demo viewer.

![Dashboard with request, token, cost and error-rate cards](docs/screenshots/desktop-dashboard.png)

| Costs | Performance |
|---|---|
| ![Estimated cost over time with pricing coverage](docs/screenshots/desktop-costs.png) | ![Latency percentiles and distribution](docs/screenshots/desktop-performance.png) |
| **Alerts** | **Mobile (390 px)** |
| ![One firing and one resolved alert](docs/screenshots/desktop-alerts.png) | <img src="docs/screenshots/mobile-dashboard.png" alt="Dashboard on a phone screen" width="260"> <img src="docs/screenshots/mobile-login.png" alt="Sign-in screen with the live demo button" width="260"> |

---

## Read-Only Demo Mode

A deployment can let visitors look around without creating an account. It is off by default.

1. Seed the demo workspace (requires `APP_ENV=dev` and `KESTREL_DEMO_PASSWORD` for the demo admin): `uv run python -m app.cli.seed_demo --confirm`
2. Set `DEMO_VIEWER_EMAIL=demo-viewer@example.com` on the API.
3. Build the frontend with `VITE_DEMO_LOGIN=true` to show the **View live demo** button.

The button signs in as a `viewer` without a password. The API only does this for an active viewer in a workspace whose slug starts with `demo-`, and that account cannot change its password. Sample data ends on the day it was seeded; `--refresh --confirm` deletes the demo workspace and seeds it again.

---

## Verified Capabilities & Feature Matrix

| Area | Implemented Capabilities | Key Modules / Docs |
|---|---|---|
| **Auth, RBAC & Audit** | Argon2id password hashing, 15-min HS256 in-memory JWTs, rotating `HttpOnly` refresh cookies with family reuse revocation & Web Locks (`X-Kestrel-Client: web`), `admin`/`viewer` RBAC, last-admin workspace lock, and append-only sanitized audit log (`/users`, `/audit`, `/settings`) | `backend/app/modules/{auth,users,audit}`, [`SECURITY.md`](docs/SECURITY.md) |
| **API Keys & Idempotent Ingest** | Workspace-scoped `kst_` keys (256-bit random, SHA-256 hash at rest, displayed strictly once), `X-API-Key` isolation, partial-unique `idempotency_key` deduplication (`ON CONFLICT DO NOTHING`), strict `extra="forbid"` rejecting prompt/response fields & non-echoing `422` validation | `backend/app/modules/{api_keys,ingest}`, [`INGEST_API.md`](docs/INGEST_API.md) |
| **Pricing Snapshots & Backfill** | Versioned workspace `model_prices`, exact `Decimal` cost math serialized as 8-decimal strings (`^\d+\.\d{8}$`), ingest-time cost snapshotting, unpriced 90d discovery, and admin SQL backfill (50k batch cap) (`/pricing`) | `backend/app/modules/pricing`, [`PRICING.md`](docs/PRICING.md) |
| **On-Demand Analytics** | Workspace `/api/v1/analytics/{summary,timeseries,breakdown,latency-distribution,cost-anomalies}` computed over raw `usage_events` (`percentile_cont`, UTC buckets, `statement_timeout = 10s`), lazy ECharts + accessible data tables (`/dashboard`, `/usage`, `/costs`, `/performance`) | `backend/app/modules/{analytics,usage}`, [`ANALYTICS.md`](docs/ANALYTICS.md), [`PERFORMANCE.md`](docs/PERFORMANCE.md) |
| **Providers & Health Worker** | Fernet-encrypted upstream provider credentials (`PROVIDER_CREDENTIALS_KEY`), strict-timeout probes (`openai_compatible`, `gemini`, `ollama`), manual & periodic decoupled APScheduler `app.worker` probes (`/providers`) | `backend/app/modules/providers`, `backend/app/worker.py` |
| **Alerts & Notification Bell** | Threshold rules (`error_rate`, `latency_p95_ms`, `cost_usd_daily`, `provider_unhealthy`), pure `Decimal` evaluator with partial-unique active dedupe (`WHERE status='firing'`), admin acknowledge flow & topbar bell (`/alerts`) | `backend/app/modules/alerts`, `frontend/src/features/alerts` |
| **Prometheus & Grafana** | Unversioned `GET /metrics` with optional bearer gate (`METRICS_AUTH_TOKEN`), normalized route templates (`KESTREL_REGISTRY`), `infra/monitoring/` Grafana dashboard & optional Compose `monitoring` profile | `backend/app/core/metrics.py`, [`compose.yaml`](compose.yaml) |
| **Python SDK & Examples** | Non-blocking `kestrel-client` (`track()`, `record()`, OpenAI/Ollama/Gemini extractors, bounded retries) plus `examples/` (`kestrel-examples`) covering OpenAI-compatible/Groq, Ollama, and Gemini with offline contract tests | [`sdk/python/`](sdk/python/README.md), [`examples/`](examples/README.md) |
| **Playwright E2E Suite** | Single-worker Chromium tests (`npm run test:e2e`, isolated from Vitest) covering register -> reload cookie persistence -> logout, one-time API key + pricing creation, full-app navigation smoke, and dark desktop/mobile captures | `frontend/e2e/kestrel.spec.ts` |
| **Production Packaging** | Multi-stage `backend/Dockerfile` (`uv`, non-root UID 10001) & `frontend/Dockerfile` (`node:24` -> `nginx:1.27`), single-origin `infra/nginx/default.conf`, `compose.prod.yaml`, backup scripts (`scripts/backup_postgres.{ps1,sh}`), and deployment runbook | [`DEPLOYMENT.md`](docs/DEPLOYMENT.md), [`compose.prod.yaml`](compose.prod.yaml) |

---

## Architecture & Tech Stack

```
App + kestrel-client (X-API-Key) ──▶ POST /api/v1/ingest/events ──┐
Browser SPA (In-memory JWT + HttpOnly Cookie) ─▶ Nginx (/api/) ──▶ FastAPI API (:8000) ──▶ PostgreSQL 17
                                                                           ▲                    ▲
APScheduler Worker (app.worker: provider probes + alert evaluation) ───────┴────────────────────┤
Prometheus (optional monitoring profile) ──▶ GET /metrics ──▶ Grafana                           │
```

| Layer | Technologies |
|---|---|
| **Backend & Worker** | Python 3.13, `uv`, FastAPI, Pydantic v2, SQLAlchemy 2.0 (sync), Alembic (`0001`–`0007`), PostgreSQL 17, Argon2id, PyJWT, Cryptography (Fernet), APScheduler, `prometheus-client`, Structlog |
| **Frontend** | React 19, TypeScript (strict), Vite 8, Tailwind CSS v4, shadcn/ui (Radix), TanStack Query, Apache ECharts, IBM Plex Sans (self-hosted) |
| **SDK & Examples** | `kestrel-client` (`httpx`), `openai`, `ollama`, `google-genai` |
| **Infrastructure & QA** | Docker Compose, Nginx, Prometheus, Grafana, GitHub Actions, pytest, Vitest, Testing Library, `vitest-axe`, Playwright, Ruff, ESLint, Prettier, Gitleaks |

**Deep-dive documentation:**
- [System Architecture (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md) & [ADRs (`docs/ARCHITECTURE_DECISIONS.md`)](docs/ARCHITECTURE_DECISIONS.md)
- [Engineering Case Study (`docs/CASE_STUDY.md`)](docs/CASE_STUDY.md) & [Demo Script (`docs/DEMO_SCRIPT.md`)](docs/DEMO_SCRIPT.md)
- [Security Architecture & Threat Model (`docs/SECURITY.md`)](docs/SECURITY.md)
- [Production Deployment & Free-Hosting Guide (`docs/DEPLOYMENT.md`)](docs/DEPLOYMENT.md)

---

## Quickstart (Local Development)

### Prerequisites
- Docker Desktop (PostgreSQL 17)
- Python 3.13 + [`uv`](https://docs.astral.sh/uv/)
- Node.js 24 (`frontend/.nvmrc`) + `npm`

### 1. Start PostgreSQL & Apply Migrations
```bash
cp .env.example .env
# Edit .env and set unique POSTGRES_PASSWORD and a >=32-char JWT_SECRET_KEY
docker compose up -d postgres
docker compose ps

cd backend
uv sync
uv run alembic upgrade head
```

### 2. Start Backend API, Worker & Frontend
```bash
# Terminal 1 — FastAPI API (127.0.0.1:8000)
cd backend
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Background Worker (optional for provider health checks & alert evaluation)
cd backend
uv run python -m app.worker

# Terminal 3 — Vite SPA (127.0.0.1:5173, proxies /api to :8000)
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. See [`docs/REAL_DATA_GUIDE.md`](docs/REAL_DATA_GUIDE.md) to ingest telemetry with `kestrel-client`, or [`sdk/python/README.md`](sdk/python/README.md) and [`examples/README.md`](examples/README.md).

### Optional Stacks
- **Local Prometheus & Grafana**: `docker compose --profile monitoring up -d` (Grafana on `127.0.0.1:3001`, Prometheus on `127.0.0.1:9090`).
- **Production-Like Compose Stack**: See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for [`compose.prod.yaml`](compose.prod.yaml), Nginx reverse proxy, and [`scripts/backup_postgres.ps1`](scripts/backup_postgres.ps1) / [`scripts/backup_postgres.sh`](scripts/backup_postgres.sh).

---

## Verification & CI Quality Gate

Every push to `main` runs **7 GitHub Actions CI jobs** in [`.github/workflows/ci.yml`](.github/workflows/ci.yml):

| Suite / CI Job | Scope | Verified Result |
|---|---|---|
| **Backend: lint, migrations, tests** | `ruff check`, `ruff format --check`, `alembic check` (zero schema drift), real PostgreSQL 17 integration & concurrency tests | **265 passed** |
| **Frontend: lint, typecheck, tests, build** | `eslint .`, `prettier --check .`, `tsc -b --noEmit`, Vitest unit/component/XSS/axe suite, Vite production build | **82 passed** |
| **E2E: Playwright against API and SPA** | Single-worker Chromium flows (`npm run test:e2e`, `frontend/e2e/`) against live FastAPI + PostgreSQL | **3 passed** |
| **SDK: lint and tests** | `kestrel-client` transport, retry, queue, and extractor unit tests + Ruff | **20 passed** |
| **Examples: lint and tests** | Offline contract tests against real `openai`, `ollama`, and `google-genai` response classes + Ruff | **6 passed** |
| **Secret scan & Dependency audit (advisory)** | `scripts/secret_scan.py`, Gitleaks commit-history scan, `pip-audit`, plus local `npm audit --audit-level=high` (`0` vulnerabilities) | **Clean** |

---

## Known Limitations

- There is no public live demo yet; deployment configs exist but have not been activated.
- Rate limiting covers sign-in only. Ingest and analytics endpoints are not throttled.
- Sign-in limits are kept in memory per API process: they reset on restart and are not shared between replicas.
- Behind a reverse proxy the API sees the proxy's address unless the server is told to trust forwarded headers, so visitors share one per-address budget and repeated wrong passwords can lock an account's sign-in for 15 minutes.
- The only browser tested end to end is Chromium.
- The free-tier blueprint (`render.yaml`) has no background worker, so provider probes and alert evaluation run only on demand there.

---

## Documentation Index

- [`docs/PRD.md`](docs/PRD.md) — Product requirements and role definitions
- [`docs/UI_SPEC.md`](docs/UI_SPEC.md) — Design tokens, WCAG contrast ratios, and chart rules
- [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) — Relational schema catalog & ERD (12 tables)
- [`docs/AUDIT_ACTIONS.md`](docs/AUDIT_ACTIONS.md) — Recorded audit events and detail schemas
- [`docs/ROADMAP.md`](docs/ROADMAP.md) · [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) · [`docs/IMPLEMENTATION_LOG.md`](docs/IMPLEMENTATION_LOG.md)
