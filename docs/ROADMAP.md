# Kestrel Engineering Roadmap

## Phased Build Philosophy

Kestrel AI Control Center is built according to a layered, defense-in-depth architectural roadmap. The engineering sequence prioritizes:
1. **Foundational Reliability & Security**: Establishing containerized data stores, modular monolith structure, strict typing, cryptographic identity, and tenant isolation before domain data arrives.
2. **Data Plane & Telemetry**: Hardened ingestion pipelines, cryptographic API key authentication, upstream provider management, and exact cost computation.
3. **Analytics & Automated Governance**: High-throughput time-series rollups, threshold monitoring, and incident alerting.
4. **User Interface & Client Experience**: Responsive React/TypeScript web client with strict in-memory token hygiene and real-time observability charts.
5. **Advanced Evaluation & Production Hardening**: Model benchmarking, prompt sandbox, multi-step tracing, and containerized production deployment.

---

## Milestone Breakdown (1–19)

| Milestone | Title | Scope Summary | Status |
|---|---|---|---|
| **M1** | Docker Environment & PostgreSQL | Docker Compose PostgreSQL 17, 127.0.0.1 binding, volume persistence, and health checks. | **Complete** |
| **M2** | Backend Skeleton & Probes | FastAPI application skeleton, Pydantic settings, Structlog with request IDs, and `/health` probes. | **Complete** |
| **M3** | Database Schema & Identity Migrations | Alembic migration framework, `workspaces` and `users` models, and dedicated test databases. | **Complete** |
| **M4** | Authentication Core & Multi-Tenancy | Argon2id hashing, 15-minute JWT tokens, `/register`, `/login`, `/me`, RBAC, and `WorkspaceScopedRepository`. | **Complete** |
| **M5** | Sessions & Audit Logging | DB-backed opaque refresh tokens with rotation and reuse detection, HttpOnly cookies, and append-only audit trail. | **Complete** |
| **M5b**| Audit Logs Schema Alignment | Corrective rebuild of `audit_logs` via migration 0003, 64-char request ID support, and constraint test coverage. | **Complete** |
| **M6** | GitHub Actions CI for Backend | GitHub Actions CI workflow (PostgreSQL 17 service, uv sync, lint, migrations, pytest), dual-layer secret scanning, and advisory pip-audit. | **Complete** |
| **M7** | User Management & Lifecycle | Admin user provisioning, role/active updates, workspace row lock on last active admin, admin password reset, self-service password change, and session revocation. | **Complete** |
| **M8** | API Keys & Telemetry Ingestion | `api_keys` model with SHA-256 hashes, prefix display, `POST /api/v1/ingest/events` with idempotency, and `GET /api/v1/usage/events` feed. | **Complete** |
| **M9a** | Python Client SDK (`kestrel-client`) | Independent `sdk/python/` package with non-blocking bounded queue, retries, `usage_from_openai`/`usage_from_ollama`/`usage_from_gemini`/`estimate_tokens`, `record()`, contract tests, and CI job. | **Complete** (reconciled M10a) |
| **M9b** | Real-Provider Example Scripts & Offline Contract Tests | Standalone `examples/` `uv` project (`kestrel-examples`), OpenAI-compatible (Groq), native Ollama, and Google Gemini scripts using `kestrel-client`, 6 offline real-type contract tests, and CI job. | **Complete** |
| **M9c** | Instrument Author's RAG App | Integrate `kestrel-client` into the author's RAG app. | **ON HOLD** (waiting for RAG app folder path and provider configuration) |
| **M10a** | Frontend Foundations & Design System | Vite + React + TypeScript SPA (`frontend/`), extracted WCAG AA light/dark tokens, layout shell, base & chart components, dev-only `/design-system`, tests, and CI job. | **Complete** |
| **M10b** | Frontend Auth & Session Flow | Memory-only JWT access tokens, HttpOnly refresh cookie (`X-Kestrel-Client: web`), single-flight + Web Locks, `AuthProvider`, route guards, `safeNextPath`, `/login`, `/register`, and `UserMenu`. | **Complete** |
| **M11a** | Model Pricing, Snapshots, Backfill & Demo Seed | `model_prices` (migration `0005`), exact `Decimal` cost calculation & plain-string JSON, `/api/v1/pricing/{models,unpriced,backfill}`, ingest cost snapshotting, and dev-only deterministic `app.cli.seed_demo`. | **Complete** |
| **M11b** | Analytics API & Performance Verification | `/api/v1/analytics/{summary,timeseries,breakdown,latency-distribution,cost-anomalies}` on raw `usage_events`, `statement_timeout`, and `kestrel_perf` measurement (`docs/PERFORMANCE.md`; `usage_hourly` deferred). | **Complete** |
| **M12a** | Dashboard Page & Part 0 Follow-Ups | Typed + validated analytics API layer, TanStack Query hooks, Dashboard UI (KPI stat cards, lazy ECharts, tables, states, demo banner), 52 Vitest tests + live contract check, and M11b seed/audit follow-ups. | **Complete** |
| **M12b** | Setup Pages (`/api-keys` & `/pricing`), Dashboard Polish & Seed Fixes | Admin-only `/api-keys` (reveal-once hygiene, revoke), read/write `/pricing` (string/BigInt rate validation, prefill, backfill), dashboard precision/layout/delta polish, non-future/2% demo seed + 3h google spike, M12a audit/refresh/perf reconciliation, `REAL_DATA_GUIDE.md`, and 63 Vitest + 239 pytest tests. | **Complete** |
| **M12c** | Usage, Costs & Performance Pages | Lazy-loaded `/usage` explorer (filters & pagination), `/costs` (coverage banner, provider/model breakdowns & anomalies per ADR-049), `/performance` (latency distribution, percentiles & error analysis), MENU nav links, and 69 Vitest tests (**M9c** stays ON HOLD). | **Complete** |
| **M13** | Provider Connections, Health Checks & Worker | Migration `0006` (`provider_connections`, `provider_health_checks`), Fernet encryption (`PROVIDER_CREDENTIALS_KEY`, ADR-051), `/api/v1/providers*` RBAC & tenant isolation, `openai_compatible`/`gemini`/`ollama` probes, decoupled `app.worker` APScheduler process, and lazy-loaded `/providers` UI. | **Complete** |
| **M14** | Alert Rules, Deduplicated Evaluator & UI | Migration `0007` (`alert_rules`, `alerts`), partial-unique firing index, pure `Decimal` evaluator & lifecycle (`fire`, `keep_firing`, `resolve`, ADR-052), APScheduler `alert_evaluation_cycle`, `/api/v1/alerts*`, lazy `/alerts` page & topbar notification bell. | **Complete** |
| **M15** | Admin & Account Pages (`/users`, `/audit`, `/settings`) | Lazy-loaded `/users` (admin user provisioning, role/activation toggles with last-admin protection, password resets), `/audit` (server action filter, client actor/target filters, lookahead pagination, XSS-safe JSON details), `/settings` (account/workspace summary, theme toggle, password change), strict zero-probe admin gating, and 80 Vitest tests. | **Complete** |
| **M16** | Prometheus Metrics & Monitoring Stack | Unversioned `/metrics` with optional `METRICS_AUTH_TOKEN`, recursive FastAPI route-template normalization (`KESTREL_REGISTRY`, ADR-053), HTTP/ingest/provider/alert counters & histograms, `infra/monitoring/` Prometheus + Grafana provisioning, and optional Compose `monitoring` profile. | **Complete** |
| **M17** | Playwright E2E & Security Review | Single-worker Chromium Playwright suite (`frontend/e2e/`, isolated from Vitest via `npm run test:e2e`) covering auth register/reload/logout, API key creation/reveal & pricing, full-app navigation smoke, and desktop/mobile dark captures; updated `docs/SECURITY.md` Threat Model checklist & verified `npm audit --audit-level=high` (`0` vulnerabilities). | **Complete** |
| **M18** | Production Docker, Nginx & Deployment Runbook | Multi-stage `backend/Dockerfile` (`uv`, non-root) & `frontend/Dockerfile` (`node:24` -> `nginx:1.27`), single-origin `infra/nginx/default.conf`, `compose.prod.yaml` (`postgres`, `api`, `worker`, `frontend` validated via `config --quiet`), PostgreSQL backup scripts (`scripts/backup_postgres.{ps1,sh}`), and `docs/DEPLOYMENT.md` (with zero-budget hosting comparison). | **Complete** |
| **M19** | Portfolio Polish, Case Study & Demo Script | Recruiter/engineering-manager polish on root `README.md` (verified feature matrix, exact test & CI counts, quickstart), architectural summary & benchmark narrative in `docs/CASE_STUDY.md`, and 3–5 minute live walkthrough in `docs/DEMO_SCRIPT.md`. | **Complete** |
| **Future** | Optional Extensions (`M9c` / Live Deploy) | Instrument author's RAG app (`M9c`, ON HOLD pending folder path & provider config); edge sliding-window rate limiting and live cloud deployment upon explicit author approval. | Optional / On Hold |
