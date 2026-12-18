# Project Context — Kestrel AI Control Center

## Current State
- **Current Phase**: Phase 1 implementation underway.
- **Completed Milestones**:
  - Milestone 0: Repository bootstrap and documentation system.
  - Milestone 1: Docker Compose PostgreSQL 17 environment (Tag: `m1-docker-postgres`).
  - Milestone 2: FastAPI backend skeleton, configuration, logging, request IDs, database connectivity, and health probes (Tag: `m2-backend-skeleton`).
  - Milestone 3: Database schema design, Alembic migrations, `workspaces` and `users` models, and dedicated test databases (Tag: `m3-alembic-identity`).
  - Milestone 4: Authentication core, Argon2id password hashing, JWT bearer tokens, RBAC, and workspace-scoped repository isolation (Tag: `m4-auth-core`).
  - Milestone 5: Sessions and audit: DB-backed opaque refresh tokens with rotation and reuse detection, HttpOnly cookies, and append-only audit trail (Tag: `m5-sessions-audit`).
  - Milestone 5b: Corrective rebuild of `audit_logs` via migration 0003, request-ID 64-character fix, model and repository updates, and full constraint test coverage (Tag: `m5b-schema-fix`).
  - Milestone 6: GitHub Actions CI for backend: PostgreSQL 17 service container, uv sync, lint, migration drift check, pytest test suite, dual-layer secret scanning (in-repo script + Gitleaks), and advisory dependency vulnerability auditing (Tag: `m6-ci`).
  - Milestone 7: User management: admin user creation, read, update, workspace row lock concurrency protection on last active admin, admin password reset, self-service password change, and session revocation (Tag: `m7-user-management`).
  - Milestone 8: API keys and telemetry ingestion: `api_keys` and `usage_events` tables (migration `0004`), `kst_` keys hashed via SHA-256, `X-API-Key` auth, strict `POST /api/v1/ingest/events` with `ON CONFLICT DO NOTHING` idempotency, and `GET /api/v1/usage/events` feed (Tag: `m8-api-keys-ingest`).
  - Milestone 9a: Standalone Python telemetry client SDK (`sdk/python/` `kestrel-client`), non-echoing 422 validation errors (ADR-034), contract test against real backend, and SDK CI job (Tag: `m9a-python-sdk`; reconciled Milestone 10a).
  - Milestone 10a: Frontend foundation & design system (`frontend/` Vite + React + TypeScript strict + Tailwind v4 + shadcn/ui + self-hosted IBM Plex Sans + Apache ECharts + `/design-system` + `docs/UI_SPEC.md` + frontend CI job) (Tag: `m10a-frontend-foundation`).
  - Milestone 10b: Frontend authentication & session flow (memory-only `tokenStore.ts`, `apiFetch` single-flight + Web Locks refresh, `AuthProvider` StrictMode-safe bootstrap, `RequireAuth`/`PublicOnly` + `safeNextPath`, `/login`, `/register`, `UserMenu`, and 35 passing Vitest tests) (Tag: `m10b-login-session`).
  - Milestone 11a: Model pricing rules (`model_prices`, migration `0005`), exact `Decimal` cost math & plain-string JSON serialization, `/api/v1/pricing/{models,unpriced,backfill}`, live ingest price snapshotting, dev-only deterministic demo seed CLI (`app.cli.seed_demo`), and 222 passing backend PostgreSQL tests (Tag: `m11a-pricing-seed`).
  - Milestone 11b: Workspace analytics API (`/api/v1/analytics/{summary,timeseries,breakdown,latency-distribution,cost-anomalies}`), `statement_timeout` protection, 9 new analytics PostgreSQL tests (231 total backend tests), `docs/AUDIT_ACTIONS.md`, `docs/ANALYTICS.md`, `docs/PERFORMANCE.md` benchmarked against scratch `kestrel_perf`, and ADR-044/045 (Tag: `m11b-analytics-api`).
  - Milestone 12a: Dashboard page (`/dashboard`), runtime contract validators, formatters, `neutral` delta polarity, lazy ECharts chunk splitting, XSS/accessibility tests (52 Vitest tests + live `test:live` contract check), M11b seed/audit follow-ups (235 backend tests), and ADR-046/047 (Tag: `m12a-dashboard`).
  - Milestone 12b: Setup pages (`/api-keys` admin-only with reveal-once hygiene, `/pricing` read/write + backfill + `REAL_DATA_GUIDE.md`), Dashboard polish (precision `<1M`, non-partial sparklines, top-right legends/UTC, 5-col Top models, `New` deltas on zero prior requests), `seed_demo` non-future/2% error/`example.com` fixes, ADR-025/`SECURITY.md`/`PERFORMANCE.md` reconciliations (239 backend tests, 63 Vitest tests + extended live check), and ADR-048 (Tag: `m12b-setup-pages`).
  - Milestone 9b: Real-provider examples `uv` project (`examples/` `kestrel-examples` for OpenAI-compatible/Groq, native Ollama, Google Gemini), 6 offline real-response contract tests, `Examples: lint and tests` CI job, `ADR-049`/`ADR-050`, and lazy-loaded protected page routes (`595.82 kB -> 502.65 kB` entry JS) (Tag: `m9b-real-provider-examples`).
  - Milestone 12c: Lazy-loaded `/usage`, `/costs`, and `/performance` analytics views, `latency-distribution` & `cost-anomalies` runtime validators/hooks, accessible chart data tables with `richText`-only tooltips, MENU navigation updates, and 69 passing Vitest tests (Tag: `m12c-analytics-pages`).
  - Milestone 13: Provider connections & health monitoring (`provider_connections`, `provider_health_checks`, migration `0006`), fail-closed Fernet encryption (`PROVIDER_CREDENTIALS_KEY`, `ADR-051`), `openai_compatible`/`gemini`/`ollama` probes, `/api/v1/providers*`, decoupled `app.worker` APScheduler process, lazy `/providers` UI, 245 backend tests, and 73 Vitest tests (Tag: `m13-providers-health`).
  - Milestone 14: Alert rules & deduplicated incident lifecycle (`alert_rules`, `alerts`, migration `0007`, partial unique `WHERE status = 'firing'`, `ADR-052`), periodic `app.worker` `alert_evaluation_cycle`, `/api/v1/alerts*` CRUD/evaluate/acknowledge/summary API, lazy `/alerts` UI + topbar `NotificationBell`, 250 backend tests, and 76 Vitest tests (Tag: `m14-alerts`).
  - Milestone 15: Admin & settings pages (lazy `/users`, `/audit`, `/settings`, zero-probe admin gating on `/users` & `/audit`, password input clearing on user create/reset & `/change-password`, server + client audit filtering & XSS-safe JSON rendering, sidebar RBAC nav, and 80 Vitest tests) (Tag: `m15-admin-pages`).
  - Milestone 16: Prometheus operational metrics & Compose monitoring profile (`prometheus-client`, low-cardinality `KESTREL_REGISTRY` & unversioned `GET /metrics` with optional `METRICS_AUTH_TOKEN`, recursive route template normalization, `ADR-053`, `infra/monitoring/` Prometheus + Grafana provisioning, optional `monitoring` Compose profile, and 253 backend tests) (Tag: `m16-monitoring`).
  - Milestone 17: Playwright E2E suite & security review (`@playwright/test` Chromium suite under `frontend/e2e/` via `npm run test:e2e` — 3 live E2E flows covering register/reload/logout, one-time API key creation/reveal + model price creation, and multi-route navigation smoke with dark desktop/mobile screenshots; `docs/SECURITY.md` Section 11 Threat Model checklist; read-only `npm audit --audit-level=high` with 0 vulnerabilities) (Tag: `m17-e2e-security`).
  - Milestone 18: Production packaging & deployment runbook (multi-stage `backend/Dockerfile` & `frontend/Dockerfile`, single-origin `infra/nginx/default.conf`, `compose.prod.yaml` with non-root API/worker/Nginx/Postgres, `scripts/backup_postgres.{ps1,sh}`, and `docs/DEPLOYMENT.md` covering migrations, TLS termination, backups, and free-hosting comparison) (Tag: `m18-deploy-prep`).
  - Milestone 19: Portfolio polish, engineering case study & demo walkthrough (polished root `README.md` with verified capabilities/test counts/quickstart, created `docs/CASE_STUDY.md` and `docs/DEMO_SCRIPT.md`, synced project status & roadmap) (Tag: `m19-portfolio`).
- **Current Milestone**: Milestone 19 complete (all planned core milestones complete; optional future work: Milestone 9c author RAG instrumentation remains ON HOLD pending RAG app path, and live cloud deployment / edge rate limiting await user approval).
- **Known Bugs**: None.
- **Next Action**: Await user decision on live cloud deployment (`docs/DEPLOYMENT.md`), edge rate limiting, or Milestone 9c RAG instrumentation.

## Development Workflow
- **Direct-to-Main**: Development proceeds directly on branch `main` using Conventional Commits. No feature branch overhead or pull request delays for solo implementation.
- **Milestone Tags**: Each completed milestone is tagged on `main` (e.g. `m6-ci`, `m7-user-management`, `m8-api-keys-ingest`, `m9a-python-sdk`, `m10a-frontend-foundation`) to provide immutable rollback points.
- **Pre-Push Quality Gate**: Gate the exact commit you push — before pushing to `main`, run in order:
  0. Verify `git status --porcelain` is **empty** (every change committed; never leave fixed files unstaged)
  1. From `frontend/`: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test -- --run`, and `npm run build`
  2. From `sdk/python/`: `uv run ruff check .`, `uv run ruff format --check .`, and `uv run pytest` (if SDK files changed; otherwise CI runs them); from `backend/` run the same plus `uv run alembic check` only if backend files changed
  3. From repo root: `python scripts/secret_scan.py`, literal git grep for `POSTGRES_PASSWORD` and `JWT_SECRET_KEY`, `docker run --rm -v "${PWD}:/repo" ghcr.io/gitleaks/gitleaks:latest detect --source /repo --redact --no-banner`, and `actionlint` if `.github/workflows/ci.yml` changed
  4. **CI Verification (`head_sha`)**: Every CI poll output must verify `head_sha=<sha> expected=<git rev-parse HEAD> match=<True|False>` before trusting job results.
  5. **Report Hygiene**: Assemble final milestone reports programmatically from `$env:TEMP\evidence\*` files into `$env:TEMP\evidence\final_report.md` (never manually retyping hashes, counts, test IDs, or step tables). **Show elisions explicitly**: show command outputs in full or state exact elided line ranges plus the evidence filename (never bare `...`).
  6. **Seed & Scratch Database Rules**: `app.cli.seed_demo` is allowed on any database (dev `kestrel`, `*_perf`, `*_ui`, `*_test`) whenever `APP_ENV == "dev"` and the target workspace slug starts with `"demo-"` (`--reset` deletes only that `demo-` workspace), whereas only `app.cli.measure_analytics` retains a `*_perf` database-name guard. During automated verification and UI smoke tests, never modify the dev database `kestrel`; instead use a disposable scratch database (`kestrel_perf` for benchmarks, `kestrel_ui` for live UI contract verification) and drop it afterwards.

## Architecture & Technology Summary
1. Modular monolith architecture with a separate worker process sharing database models and code.
2. Ingest-API-first telemetry model (`POST /api/v1/ingest/events`) using workspace API key authentication.
3. Backend powered by Python 3.13, FastAPI, SQLAlchemy 2.0 (synchronous), Alembic, and PostgreSQL 17.
4. Dependency management driven by `uv` using `pyproject.toml` and `uv.lock`.
5. Frontend single-page application built with React, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query, and Apache ECharts.
6. Observability driven by Prometheus metrics scraping (`/metrics`) and Grafana operational dashboards.

## Backend Structure
```
backend/
  app/
    main.py                 # Application factory create_app() and entrypoint
    core/
      base.py               # DeclarativeBase, naming conventions, and common mixins
      config.py             # Pydantic Settings loading from env and root .env
      db.py                 # Lazy SQLAlchemy engine, sessionmaker, and get_db dependency
      logging.py            # Structlog configuration (JSON for prod, console for dev)
      middleware.py         # Request-ID tracking and structured access logging
      models_registry.py    # Centralized model registry for Alembic discovery
      tenancy.py            # WorkspaceScopedRepository multi-tenant base class
    modules/
      analytics/            # Usage summary, timeseries, breakdown, latency distribution & anomalies
        params.py
        queries.py
        router.py
        schemas.py
        service.py
      audit/                # Operational and security audit logging
        models.py           # AuditLog model with composite indexing
        repository.py       # Workspace-scoped audit log querying
        router.py           # /audit-logs administrative endpoint
        schemas.py          # AuditLogRead Pydantic schema
        service.py          # Audit recording service with defense-in-depth sanitization
      auth/                 # User model, authentication and role definitions
        dependencies.py     # CurrentUser and AdminUser token dependencies
        models.py           # User and RefreshToken SQLAlchemy models and Role enum
        repository.py       # Scoped UserRepository and unscoped lookups
        router.py           # /auth endpoints (register, login, refresh, logout, me)
        schemas.py          # Pydantic schemas for auth and profile
        security.py         # Argon2id password hashing and JWT/refresh token helpers
        service.py          # Registration, login authentication workflows
        sessions.py         # Refresh token rotation, reuse detection, and revocation
      platform/             # Liveness (/health) and readiness (/health/ready) probes
        router.py
        schemas.py
      pricing/              # Model pricing rules, cost calculation, unpriced discovery & backfill
        cost.py
        models.py
        repository.py
        router.py
        schemas.py
        service.py
      users/                # User management (create, read, update, admin password reset)
        router.py           # /users endpoints (admin-restricted)
        schemas.py          # CreateUserRequest, UpdateUserRequest, SetPasswordRequest
        service.py          # User lifecycle and last-admin invariant protection
      workspaces/           # Workspace model and multi-tenant management
        models.py
  migrations/               # Alembic database migrations environment
    versions/
      0001_create_workspaces_and_users.py
      0002_create_refresh_tokens_and_audit_logs.py
      0003_rebuild_audit_logs_to_match_schema_design.py
      0004_create_api_keys_and_usage_events.py
      0005_create_model_prices.py
  cli/
    measure_analytics.py    # Dev & *_perf database analytics benchmark CLI
    seed_demo.py            # Dev deterministic demo seed CLI (demo-* slug, --confirm & password guard)
  tests/
    conftest.py             # TestClient, kestrel_test DB engine, and savepoint fixtures
    test_audit.py           # Audit service, sanitization, and endpoint RBAC/isolation tests
    test_auth_api.py        # Registration, login, profile, and RBAC endpoint tests
    test_auth_security.py   # Argon2id and JWT unit tests
    test_config.py          # Configuration loading and secret masking tests
    test_docs_exposure.py   # Swagger/OpenAPI exposure tests across environments
    test_health.py          # /health and /health/ready liveness and readiness tests
    test_migrations.py      # Alembic upgrade/downgrade/upgrade lifecycle and drift tests
    test_models_workspaces_users.py # Workspace and User ORM models & constraint tests
    test_request_id.py      # X-Request-ID propagation, validation, and generation tests
    test_secret_scan_script.py # Secret scanner script behavior and synthetic detection tests
    test_sessions.py        # Refresh token rotation, reuse detection, cookie, and logout tests
    test_tenancy.py         # WorkspaceScopedRepository isolation tests
scripts/
  secret_scan.py            # In-repo standard library secret scanner
.github/
  workflows/
    ci.yml                  # GitHub Actions CI workflow (backend, secrets, dependency-audit)
```
