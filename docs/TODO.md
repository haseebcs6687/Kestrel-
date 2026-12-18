# Project TODO & Remaining Planning

## Completed Tasks
- [x] **Milestone 0**: Repository bootstrap, folder structure, git safety, PR template, PRD, Architecture, and ADRs.
- [x] **Milestone 1**: Docker Desktop installation, Docker Compose setup with pinned PostgreSQL 17, `127.0.0.1` binding, named volume persistence, and `pg_isready` healthcheck.
- [x] **Milestone 2**: FastAPI backend skeleton, configuration with secret masking, structlog with request IDs, database connection module, unversioned `/health` and `/health/ready` probes, pytest test suite, and direct-to-main workflow.
- [x] **Milestone 3**: Database schema design (`docs/DATABASE_SCHEMA.md`), Alembic migration environment (`0001_create_workspaces_and_users.py`), SQLAlchemy 2.0 `Workspace` and `User` models, and test database infrastructure with transactional savepoints.
- [x] **Milestone 4**: Authentication core: Argon2id password hashing, JWT bearer tokens, registration (`/register`), authentication (`/login`), profile (`/me`), RBAC (admin/viewer), workspace-scoped repository isolation (`WorkspaceScopedRepository`), and security architecture (`docs/SECURITY.md`).
- [x] **Milestone 5**: Sessions and audit: DB-backed opaque refresh tokens with rotation and reuse detection, HttpOnly cookies, append-only audit trail (`audit_logs`), and `/api/v1/audit-logs` endpoint.
- [x] **Milestone 5b**: Corrective milestone: migration 0003 rebuilds `audit_logs` to match schema design, full 64-char request-ID support, and constraint/session test coverage.
- [x] **Milestone 6**: GitHub Actions CI for backend (PostgreSQL 17 service container, uv sync, linting, migration drift check, pytest suite, in-repo secret scanner script with tests, Gitleaks, and advisory dependency vulnerability auditing).
- [x] **Milestone 7**: User management & lifecycle: admin user creation, read, update, workspace row lock concurrency protection on last active admin, admin password reset, self-service password change, and session revocation.
- [x] **Milestone 8**: API keys & telemetry ingestion: `api_keys` and `usage_events` (migration `0004`), `kst_` SHA-256 keys, `X-API-Key` auth, `POST /api/v1/ingest/events` with idempotency, and `GET /api/v1/usage/events`.
- [x] **Milestone 9a**: Standalone Python client SDK (`sdk/python/` `kestrel-client`), non-echoing 422 handler, backend contract test, local gitleaks quality gate, and SDK CI job (reconciled M10a).
- [x] **Milestone 9b**: Real-provider example scripts (`examples/` `kestrel-examples` for OpenAI-compatible/Groq, native Ollama, Google Gemini), offline contract tests against real provider response classes, `Examples: lint and tests` CI job, and M12b follow-ups (`ADR-049`/`ADR-050`, lazy-loaded protected page routes reducing entry chunk from `595.82 kB` to `502.65 kB`).
- [ ] **Milestone 9c**: Instrument author's RAG app (**ON HOLD** pending RAG folder path).
- [x] **Milestone 10a**: Frontend foundation & design system (`frontend/` Vite + React + TypeScript strict + Tailwind v4 + shadcn/ui + self-hosted IBM Plex Sans + WCAG AA light/dark tokens + shell + ECharts + dev `/design-system` + tests + CI job + `docs/UI_SPEC.md`).
- [x] **Milestone 10b**: Frontend authentication & session flow (memory-only access token, HttpOnly refresh cookie + single-flight + Web Locks, `AuthProvider`, route guards + `safeNextPath`, `/login` & `/register`, `UserMenu`, 35 passing Vitest tests, ADR-040/041).
- [x] **Milestone 11a**: Model pricing rules (`model_prices`, migration `0005`), exact `Decimal` cost computation, ingest snapshots, unpriced 90d listing, SQL backfill (50k batch cap), and dev-only deterministic demo seed CLI (`app.cli.seed_demo`, ADR-042/043).
- [x] **Milestone 11b**: Workspace analytics API (`/api/v1/analytics/{summary,timeseries,breakdown,latency-distribution,cost-anomalies}`), `statement_timeout`, 9 analytics PostgreSQL tests (`test_analytics.py`), `docs/ANALYTICS.md`, `docs/PERFORMANCE.md`, `docs/AUDIT_ACTIONS.md`, and ADR-044/045.
- [x] **Milestone 12a**: Dashboard page (`/dashboard`), runtime API validators, `en-US` formatters, `neutral` delta polarity, lazy ECharts splitting, XSS/accessibility tests (52 Vitest tests + `npm run test:live` contract check), M11b seed/audit follow-ups, and ADR-046/047.
- [x] **Milestone 12b**: Setup pages (`/api-keys` admin-only reveal-once lifecycle, `/pricing` list/create/prefill/backfill with `BigInt` rate checks), Dashboard polish (numbers, non-partial sparklines, top-right legends, 5-col models, `New` deltas), `seed_demo` partial-day & 2% error + 3h google spike fixes, M12a doc/perf reconciliations, `docs/REAL_DATA_GUIDE.md`, ADR-048, and 63 Vitest + 239 pytest tests.
- [x] **Milestone 12c**: Lazy-loaded analytics views (`/usage` paginated & filterable explorer, `/costs` coverage/partial banners, provider/model spend breakdowns & cost anomalies per ADR-049, `/performance` p50/p95/p99 latency distribution & error analysis), `MENU` navigation enabled, chart fallback tables & `richText` tooltip safety, and 69 Vitest tests passing.
- [x] **Milestone 13**: Provider connections & health monitoring (`provider_connections` & `provider_health_checks` via Migration `0006`), Fernet secret encryption (`PROVIDER_CREDENTIALS_KEY`, fail-closed, ADR-051), `/api/v1/providers*` REST CRUD/check/health with strict RBAC & 404 isolation, `openai_compatible`/`gemini`/`ollama` adapters, decoupled APScheduler `app.worker`, lazy-loaded `/providers` SPA view, 245 backend pytest tests, and 73 frontend Vitest tests passing.
- [x] **Milestone 14**: Workspace alert rules & incident lifecycle (`alert_rules` & `alerts` via Migration `0007` with partial unique firing index `uq_alerts_workspace_dedupe_firing`), pure Decimal evaluator (`fire`, `keep_firing`, `resolve`, ADR-052), periodic `app.worker` evaluation (`alert_evaluation_cycle`), `/api/v1/alerts*` CRUD/evaluate/acknowledge/summary endpoints, lazy-loaded `/alerts` SPA page + topbar `NotificationBell`, 250 backend pytest tests, and 76 frontend Vitest tests passing.
- [x] **Milestone 15**: Admin & account pages: lazy-loaded `/users` (admin-only user list/create, role/active toggles surfacing 409/400 last-admin errors, password reset clearing fields), `/audit` (admin-only paginated audit explorer with server `action` filter, client `actor_type`/`target_type` filters, and plaintext XSS-safe JSON details), `/settings` (read-only profile/workspace summary, `change-password` form clearing inputs, Light/Dark theme switcher), sidebar RBAC links, and 80 passing Vitest tests.
- [x] **Milestone 16**: Operational observability: added `prometheus-client`, low-cardinality `KESTREL_REGISTRY` & unversioned `GET /metrics` with optional `METRICS_AUTH_TOKEN` (`ADR-053`), middleware route-template normalization, ingest/provider/alert metrics, `infra/monitoring/` Prometheus + Grafana provisioning (`kestrel-ops.json`), optional Compose `monitoring` profile, and `253` passing backend tests (`test_metrics.py`).
- [x] **Milestone 17**: End-to-end verification & security review: added Chromium Playwright E2E suite (`frontend/e2e/kestrel.spec.ts`, `frontend/playwright.config.ts`, `npm run test:e2e`, `3 passed` against disposable `kestrel_e2e` covering auth register/reload/logout, one-time API key reveal + pricing creation, and multi-page navigation smoke with dark desktop/mobile screenshots), updated `docs/SECURITY.md` with Section 11 Threat Model & Security Review checklist, and ran read-only `npm audit --audit-level=high` (`0` vulnerabilities).

## Remaining Planning Tasks
- [x] **Database Schema & ERD**: Detailed entity-relationship model covering all 12 tables, constraints, indexes, and Mermaid ERD in `docs/DATABASE_SCHEMA.md`.
- [ ] **API Specification**: OpenAPI 3.1 specification for all endpoints across auth, workspaces, api_keys, providers, ingest, analytics, pricing, alerts, and platform.
- [ ] **Detailed Folder Structure**: Complete file tree layout for `backend/app/` (modules, schemas, models, repositories) and `frontend/src/` (components, hooks, pages).
- [x] **Security Architecture & Key Management**: Argon2id configuration, JWT token security constants, dynamic database-backed authorization, session rotation, audit logging, and secret hygiene in `docs/SECURITY.md` and ADR-020..026.
- [x] **Monitoring Architecture**: Prometheus metric definitions (counters, histograms for HTTP, ingest, provider probes, and alert evaluations) and Grafana dashboard provisioning (`infra/monitoring/`).
- [x] **Testing Strategy**: Unit suites (`sdk/python`, `examples`), PostgreSQL savepoint suites (`backend`), jsdom Vitest + axe suites (`frontend`), and single-worker Chromium Playwright E2E suite (`frontend/e2e/` via `npm run test:e2e`).
- [ ] **Deployment Architecture**: Production Dockerfile builds, multi-stage optimization, Nginx reverse proxy configuration, and volume backup strategies.
- [x] **Roadmap & Milestone Schedule**: Detailed breakdown of Milestones 1 through 19 with explicit acceptance criteria in `docs/ROADMAP.md`.
- [ ] **Risk Register & Mitigations**: Analysis of technical risks (e.g., ingestion write amplification, provider rate limits) and corresponding fallbacks.
- [x] **Phase 2 UI/UX Design System**: Token definitions (typography, spacing, colors), WCAG ratios, layout, and chart rules in `docs/UI_SPEC.md`.
- [ ] **Analytics Rollups (`usage_hourly`)**: Add `usage_hourly` rollup table when real workspace event volume justifies it (see `docs/PERFORMANCE.md` Tier 2 observations & ADR-044).
- [ ] **Dashboard UX & Feature Follow-Ups (Post-M12a)**: Local-time display toggle on analytics views (complementing UTC defaults); provider availability and recent alerts cards on `/dashboard` when M13/M14 provider health & alert features exist.

## Upcoming Milestones
- **Milestone 8**: Ingestion API endpoint (`POST /api/v1/ingest/events`), API key authentication (`api_keys`), and telemetry payload validation.
- **Milestone 9**: Thin Python telemetry client wrapper SDK (sync/async buffer queue with background thread flush).
- **Milestone 10**: Provider connections (`provider_connections`), Fernet credential encryption, and latency health probes.
- **Milestone 11**: Model pricing rate cards (`model_prices`) and real-time USD cost calculation.
- **Milestone 12**: Usage analytics engine, pre-aggregated rollups (`usage_hourly`), and latency percentiles.
- **Milestone 13**: Alert rules engine (`alert_rules`, `alerts`) and incident deduplication lifecycle.
- **Milestone 14**: Outbound notification webhooks (Slack, Discord, generic) with delivery retry policies.
- **Milestone 15**: Rate limiting (Redis sliding-window) and edge hardening (CORS, security headers).
- **Milestone 16**: Frontend foundations (Vite, React 19, TypeScript, Tailwind CSS, shadcn/ui).
- **Milestone 17**: Frontend auth flows, in-memory token storage, silent background refresh, and route guards.
- **Milestone 18**: Observability dashboard, live velocity graphs, and cost breakdown charts.
- **Milestone 19**: Incident manager, audit log viewer, and API key management console.
- **Milestone 20**: Prompt evaluation sandbox, model benchmarking, and side-by-side comparison matrix.
- **Milestone 21**: Production packaging, Docker multi-stage images, and GitHub Actions CI/CD workflows.
