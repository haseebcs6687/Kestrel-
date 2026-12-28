# Implementation Log — Kestrel AI Control Center

## 2026-12-29 — API hosting moved to Vercel

- Render asked for a payment card, so the demo API is configured as a second Vercel project (`backend/vercel.json`, `[tool.vercel]`, `.python-version`).
- Verified locally: backend 266 passed; the app starts and serves `/health` from a runtime-only install. Not yet deployed.

---

## 2026-12-29 — Preparing the public demo deployment

- The session check now waits 75 s (was 15 s) and explains the delay, so a sleeping free-tier API is not reported as unreachable.
- Database connect timeout raised from 2 s to 10 s for serverless Postgres wake-up.
- `render.yaml` generates the JWT and metrics tokens and enables the demo viewer.
- New `demo-data.yml` workflow migrates and re-seeds the demo database (off until `DEMO_DEPLOYMENT=true`).
- CI now builds the API image and checks `/health`.
- Verified locally: backend 265 passed, frontend 82 passed, migrate + `seed_demo --refresh` twice on an empty database. Nothing is deployed yet.

---

## 2026-12-29 — Read-only demo mode and sign-in rate limiting

- Added opt-in password-less sign-in for a seeded `viewer` (`POST /api/v1/auth/demo-login`, `DEMO_VIEWER_EMAIL`, `VITE_DEMO_LOGIN`); password change is refused for that account.
- Added in-memory sliding-window limits on failed logins and demo sign-ins, with `Retry-After`.
- `seed_demo` now creates the viewer, three sample provider connections, three alert rules and their incidents, and has `--refresh`.
- Fixed `seed_demo --reset` failing with a foreign-key error once the demo workspace had alert rules or provider connections.
- Alert summaries no longer print eight decimal places for every number.
- Verified locally: backend 265 passed, frontend 81 passed; screenshots in `docs/screenshots/`.

---

## 2026-12-29 — Fixes: Backfill Query Plan, Sign-Out Redirect, E2E in CI

- **Cost backfill could run for minutes.** The `UPDATE` joined `usage_events` to itself through a CTE. With stale planner statistics PostgreSQL chose a nested loop of batch × batch rows. The statement now reads `usage_events` once and joins only `model_prices`. A regression test checks the query plan. On a Windows development machine the 50k-row test went from 425 s to 20 s.
- **Sign-out led to `/login?next=…`.** The route guard re-rendered before the sign-out handler navigated, so the next person to sign in could be sent to the previous user's page.
- **E2E suite failed 3/3 and was not in CI.** Fixed stale selectors (controls added after the suite was written share their names), ignored only the expected `401` from the signed-out refresh probe, and added the `e2e` CI job.
- **`test_settings_load_from_environment` assumed port 5432.** It now sets the port it asserts.

---

## 2026-12-19 — Milestone 20: Free-Tier Cloud Deployment Config (`render.yaml`, `vercel.json`)

### Objectives
- Cloud Blueprint & Edge Config (`render.yaml`, `frontend/vercel.json`, `docs/`):
  - Added [`render.yaml`](../render.yaml) (Render free-tier Docker Blueprint for `kestrel-api` targeting `backend/Dockerfile`, `/health` check, `PORT=8000`, `PGSSLMODE=require`, and `sync: false` secrets for discrete `POSTGRES_*` keys, `JWT_SECRET_KEY`, `PROVIDER_CREDENTIALS_KEY`, and `METRICS_AUTH_TOKEN`, noting `app.worker` omission on free tier and why `DATABASE_URL` / `CORS_ALLOWED_ORIGINS` are unused by `Settings`).
  - Added [`frontend/vercel.json`](../frontend/vercel.json) with SPA fallback rewrite to `/index.html` and security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`), keeping `/api/*` free of fake placeholder URLs.
  - Updated `docs/DEPLOYMENT.md` (Section 7 Neon + Render + Vercel deployment checklist + `/api/:path*` rewrite snippet), `docs/PROJECT_STATUS.md`, and `docs/IMPLEMENTATION_LOG.md`.

---

## 2026-12-19 — Milestone 19: Portfolio README, Engineering Case Study & Demo Script

### Objectives
- Part 1 — Portfolio & Presentation Docs (`README.md`, `docs/CASE_STUDY.md`, `docs/DEMO_SCRIPT.md`):
  - Polished root `README.md` with accurate CI badge, zero-prompt/response telemetry pitch, verified 10-area capability matrix, architecture topology diagram & stack table, local/monitoring/prod quickstarts, and exact verified suite counts (`253` backend pytest, `80` frontend Vitest, `3` Playwright E2E, `20` SDK pytest, `6` examples pytest, `6` CI jobs).
  - Authored `docs/CASE_STUDY.md` capturing Kestrel's design constraints, six core ADR pillars (`ADR-020..053`), security model highlights (`docs/SECURITY.md`), empirically measured Tier 1/Tier 2 PostgreSQL benchmarks (`docs/PERFORMANCE.md`), and CI/security verification summary.
  - Authored `docs/DEMO_SCRIPT.md` with a structured 3–5 minute live portfolio walkthrough covering auth cookie hygiene, analytics & `Decimal` cost controls, one-time API key reveal + `kestrel-client`, Fernet provider checks + worker alerts, and `compose.prod.yaml`.
- Part 2 — Final Docs Sync (`docs/`):
  - Updated `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md` to mark M19 complete while noting optional future work (`M9c` author RAG app instrumentation and live cloud deployment / edge rate limiting upon approval).

---

## 2026-12-18 — Milestone 18: Production Docker, Nginx & Deployment Runbook

### Objectives
- Part 1 — Production Containers, Nginx Proxy & Orchestration (`backend/Dockerfile`, `frontend/Dockerfile`, `infra/nginx/default.conf`, `compose.prod.yaml`, `.dockerignore`):
  - Added multi-stage `backend/Dockerfile` (Python 3.13 + `uv --frozen --no-dev --no-editable`, non-root `kestrel` UID 10001 user serving `uvicorn app.main:app` or overridden `python -m app.worker`) and `frontend/Dockerfile` (`node:24-slim` build -> `nginx:1.27-alpine`), plus `.dockerignore` files excluding `.venv`, `node_modules`, `.git`, and `.env*`.
  - Created `infra/nginx/default.conf` single-origin reverse proxy (SPA `try_files` fallback on `/`, `/api/` + `/health` + `/health/ready` proxied to `api:8000`, `/metrics` blocked with `404` on public proxy, strict `script-src 'self'` CSP & baseline security headers, 1 MB API body limit, no CORS needed).
  - Created `compose.prod.yaml` (`kestrel-prod`: `postgres:17`, `api`, `worker`, `frontend` with healthchecks and fail-closed env var interpolation; zero hardcoded passwords); verified syntax via `docker compose --env-file NUL -f compose.prod.yaml config --quiet` using inline placeholder env vars only.
- Part 2 & Part 3 — Backup Scripts, Runbook & Documentation (`scripts/backup_postgres.{ps1,sh}`, `docs/DEPLOYMENT.md`, `docs/`):
  - Created `scripts/backup_postgres.ps1` and `scripts/backup_postgres.sh` (custom-format `pg_dump` outside git with explicit repo-tree write guard; verified `.ps1` dump + `pg_restore --list` exit `0` against `kestrel_test` and verified repo-path refusal).
  - Authored `docs/DEPLOYMENT.md` covering `compose.prod.yaml` execution, required production env vars, `alembic upgrade head` run step, backup/restore verification, Caddy/proxy HTTPS termination, and zero-budget free-hosting comparison (noting live deployment awaits user approval).
  - Updated `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md`.

---

## 2026-12-18 — Milestone 17: Playwright E2E Suite & Security Review

### Objectives
- Part 1 — Playwright E2E Suite (`frontend/e2e/`, `frontend/playwright.config.ts`, `frontend/` tooling):
  - Installed `@playwright/test` (`^1.66.1`) and Chromium (`161.0.8219.4`); isolated Playwright execution cleanly from `npm test -- --run` (Vitest excludes `e2e/**`) under `npm run test:e2e` with `tsconfig.node.json`, `eslint.config.js`, and `.gitignore` coverage.
  - Added `frontend/playwright.config.ts` (single-worker sequential mode, no embedded web server) and `frontend/e2e/kestrel.spec.ts` covering: (1) workspace registration -> auto-login -> hard reload refresh-cookie persistence -> sign-out, (2) admin one-time API key creation/reveal/dismiss on `/api-keys` + model price creation on `/pricing`, and (3) authenticated navigation smoke across `/usage`, `/costs`, `/performance`, `/providers`, `/alerts`, `/users`, `/audit`, and `/settings` with zero unexpected runtime/console/5xx errors plus desktop (`1280x800`) and mobile (`390x844`) dark-mode captures to `$env:TEMP\evidence\screenshots\`.
  - Executed `npm run test:e2e` against detached backend (`python.exe -m uvicorn`) backed by disposable PostgreSQL DB `kestrel_e2e` and detached Vite (`node.exe vite.js`), achieving `3 passed`; stopped both recorded PIDs cleanly, confirmed ports `8000` and `5173` closed, and dropped `kestrel_e2e`.
- Part 2 & Part 3 — Security Review & Documentation (`docs/SECURITY.md`, `docs/`):
  - Added Section 11 (`Threat Model & Security Review Checklist (Milestone 17)`) to `docs/SECURITY.md` covering multi-tenant isolation, auth & session hardening, secrets & privacy, observability hygiene, and dependency audits; fixed duplicate Section 7 numbering and refreshed stale table statuses (`/change-password` M15, `/metrics` M16, E2E & `npm audit` M17).
  - Ran read-only `npm audit --audit-level=high` (`0` vulnerabilities) and updated `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md`.

---

## 2026-12-18 — Milestone 16: Prometheus Metrics & Monitoring Stack

### Objectives
- Part 1 — Backend Prometheus Metrics (`backend/`):
  - Added `prometheus-client` (`0.27.0`) to `backend/pyproject.toml` and `uv.lock`; created low-cardinality `KESTREL_REGISTRY` in `app/core/metrics.py` tracking `kestrel_http_requests_total`, `kestrel_http_request_duration_seconds`, `kestrel_ingest_events_total`, `kestrel_provider_health_checks_total`, and `kestrel_alerts_evaluated_total` without PII, tenant IDs, secrets, or prompt/response text.
  - Updated `RequestIdAndLoggingMiddleware` (`middleware.py`) to recursively resolve FastAPI `_IncludedRouter`-prefixed route templates (`_collect_route_templates`, collapsing arbitrary unmatched URLs to `"unmatched"`), added optional `METRICS_AUTH_TOKEN` bearer authentication (`Settings` + `.env.example` + constant-time `hmac.compare_digest`), and exposed unversioned `GET /metrics` in `platform/router.py`.
- Part 2 & Part 3 — Monitoring Stack, Tests & Documentation (`infra/monitoring/`, `compose.yaml`, `backend/tests/`, `docs/`):
  - Created `infra/monitoring/prometheus.yml`, `infra/monitoring/grafana/provisioning/{datasources/prometheus.yml,dashboards/dashboards.yml}`, and `infra/monitoring/grafana/dashboards/kestrel-ops.json` covering HTTP request/error rate, p50/p95/p99 latency, ingest throughput by provider/status, and provider/alert health; added optional `monitoring` profile services (`prometheus`, `grafana`) to `compose.yaml` (validated cleanly with `docker compose config --quiet`).
  - Added `tests/test_metrics.py` (3 tests -> `253` total backend PostgreSQL tests) verifying Prometheus exposition format, normalized templates, ingest/provider/alert counters, bearer enforcement (`401`/`403`/`200`), zero PII/UUID leakage, and valid Grafana JSON; updated `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, `IMPLEMENTATION_LOG.md`, and `ARCHITECTURE_DECISIONS.md` (`ADR-053`).

---

## 2026-12-18 — Milestone 15: Admin & Settings Pages (`/users`, `/audit`, `/settings`)

### Objectives
- Part 1 — API Layer, Admin Pages, Settings & Routing (`frontend/src/`):
  - Extended `lib/types.ts`, `lib/validation/setupForms.ts`, and `lib/api/client.ts` (`changePasswordRequest`, safe HTTP 409/400 messages for user provisioning, last-admin lock, and password change); created `lib/api/users/` and `lib/api/audit/` with runtime contract validators (`parseUserRead`/`parseUserList`, `parseAuditLogEntry`/`parseAuditLogList` throwing `ApiError kind="contract"`), `gcTime: 0` on password mutations, and TanStack Query hooks.
  - Built lazy-loaded `/users` (`UsersPage.tsx`, `CreateUserDialog.tsx`, `ResetPasswordDialog.tsx`: admin-only zero-probe viewer gate, user list with UTC dates, role/active toggles surfacing last-admin 409/400 errors, password inputs cleared immediately on submit/close), `/audit` (`AuditLogsPage.tsx`: admin-only zero-probe gate, server-side `action` filter, clearly labeled client-side `actor_type`/`target_type` filters, 25-row lookahead pagination, plaintext XSS-safe JSON details), and `/settings` (`SettingsPage.tsx`: read-only `/auth/me` account & workspace profile, Light/Dark `useTheme()` toggle, and `POST /api/v1/auth/change-password` form clearing all inputs); enabled `Users` and `Audit Log` (admin-only) plus `Settings` (all authenticated users) in `nav.ts` and `router.tsx`.
- Part 2 & Part 3 — Tests & Documentation (`frontend/src/test/`, `docs/`):
  - Added `admin-pages.test.tsx` (viewer zero-network gating on `/users` & `/audit`, create/toggle/last-admin 409/reset-password clearing, server & client audit filtering + pagination + XSS safety, `/settings` metadata/theme/change-password clearing, runtime validators, zero console warnings, and `vitest-axe`) and updated `layout.test.tsx` & `router.test.tsx` (`80/80` passing Vitest tests); updated `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md`.

---

## 2026-12-18 — Milestone 14: Alert Rules, Incident Evaluator, Worker Cycle & UI

### Objectives
- Part 0 & Part 1 — M13 Test Count Doc Fix & Migration `0007` (`docs/`, `backend/`):
  - Corrected M13 backend test count note (`246` -> `245`) in `PROJECT_STATUS.md`, `TODO.md`, `IMPLEMENTATION_LOG.md`, and `PROJECT_CONTEXT.md`.
  - Created `alert_rules` and `alerts` SQLAlchemy models (`app/modules/alerts/models.py`) registered in `models_registry.py` and reversible Migration `0007` (`create alert_rules and alerts`) with partial unique index `uq_alerts_workspace_dedupe_firing` (`WHERE status = 'firing'`); verified zero drift on scratch DB and in `test_migrations.py`.
- Part 2 — Alerts Module & Decoupled Worker (`backend/app/modules/alerts/`, `backend/app/worker.py`):
  - Implemented pure `Decimal` comparison, deduplication key building, and deterministic incident state transitions (`fire`, `keep_firing`, `resolve`, `noop`) in `evaluator.py` (`ADR-052`).
  - Built workspace-scoped SQL metric queries (`error_rate`, `latency_p95_ms`, `cost_usd_daily`, `provider_unhealthy`), CRUD, on-demand evaluation, acknowledgement, and summary endpoints under `/api/v1/alerts*` with strict RBAC, audit logging (`alert_rule.*`, `alert.acknowledge`, `alert.evaluate`), and 404 cross-tenant isolation, plus periodic `alert_evaluation_cycle` inside `app.worker`.
- Part 3 & Part 4 — Frontend `/alerts`, Notification Bell, Tests & Docs (`frontend/`, `backend/tests/`, `docs/`):
  - Added typed alert contracts, runtime validators (`parseAlert*`), TanStack Query hooks, form validators (`setupForms.ts`), topbar `NotificationBell` displaying unacknowledged firing badge linking to `/alerts`, and lazy-loaded `/alerts` SPA view (`Alerts` + `Rules` tabs, status/severity filters, admin acknowledge/evaluate/CRUD dialogs, `MENU` nav link enabled).
  - Added `test_alerts.py` + `test_migration_0007_upgrade_downgrade_and_constraints` (`250` total backend tests) and `alerts-page.test.tsx` (`76` total frontend Vitest tests); updated `DATABASE_SCHEMA.md`, `AUDIT_ACTIONS.md`, `ARCHITECTURE_DECISIONS.md` (`ADR-052`), `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md`.

---

## 2026-12-18 — Milestone 13: Provider Connections, Health Checks & Worker

### Objectives
- Part 1 & Part 2 — Migration `0006`, Fernet Encryption, Providers API & APScheduler Worker (`backend/`):
  - Added `provider_connections` and `provider_health_checks` SQLAlchemy models (`app/modules/providers/models.py`), registered in `models_registry.py`, and created reversible Migration `0006` (`create provider_connections and provider_health_checks`, zero schema drift confirmed via `alembic check` and `test_migrations.py`).
  - Added `PROVIDER_CREDENTIALS_KEY` (`SecretStr | None`), `HEALTH_CHECK_INTERVAL_SECONDS`, and `HEALTH_CHECK_TIMEOUT_SECONDS` to `Settings`; implemented fail-closed Fernet helpers (`crypto.py`), lightweight `httpx` adapters for `openai_compatible`, `gemini`, and `ollama` (`adapters.py`), workspace-scoped CRUD/check/health endpoints (`/api/v1/providers*`, `router.py`, `service.py`, `repository.py`), and a decoupled APScheduler worker (`app.worker`). Never exposes plaintext or encrypted secrets in API responses, audit logs, or structured logs.
- Part 3 & Part 4 — Frontend `/providers`, Tests & Documentation (`frontend/`, `backend/tests/`, `docs/`):
  - Added runtime contract validators & TanStack Query hooks (`lib/api/providers/`), form validators (`setupForms.ts`), and lazy-loaded `/providers` UI (`ProvidersPage.tsx`, `ProviderFormDialog.tsx` clearing key inputs on submit/close, `DeleteProviderDialog.tsx`, `ProviderHealthHistoryDialog.tsx`), plus enabled `Providers` in `CONFIGURE` sidebar navigation.
  - Added backend tests (`test_providers.py`, `test_migrations.py`, `test_config.py` -> `245` total PostgreSQL tests) and frontend Vitest tests (`providers-page.test.tsx`, `layout.test.tsx`, `router.test.tsx` -> `73` total Vitest tests); updated `DATABASE_SCHEMA.md`, `AUDIT_ACTIONS.md`, `ARCHITECTURE_DECISIONS.md` (`ADR-051`), `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md`.

---

## 2026-12-18 — Milestone 12c: Usage, Costs & Performance Pages

### Objectives
- Part 1 — Analytics API Extensions & Analytical Pages (`frontend/src/`):
  - Extended `lib/api/analytics/` (`validators.ts`, `client.ts`, `hooks.ts`, `index.ts`) with runtime contract parsers (`parseLatencyDistributionResponse`, `parseCostAnomaliesResponse`), query functions (`getLatencyDistribution`, `getCostAnomalies`, paginated/filterable `getUsageEvents`), TanStack Query hooks, `formatOptionalUsd`/`usdStringToChartValue` (`ADR-049`), shared `EChartCanvas`, `AnalyticsToolbar`, and `useUrlRange`.
  - Built lazy-loaded `/usage` (`UsagePage.tsx`: status/provider/model/app/date-range filters, 25-row pagination via `limit + 1` lookahead, UTC timestamps, tokens, latency, status, error type, and `"—"` for unpriced cost), `/costs` (`CostsPage.tsx`: `Partial` cost-coverage banner, `"Estimated at list price"` cues, cost timeseries chart, provider & model spend tables + bar charts, and `/cost-anomalies` table), and `/performance` (`PerformancePage.tsx`: `p50`/`p95`/`p99` & error-rate KPIs, fixed-edge latency distribution histogram, latency percentiles timeseries, errors over time chart, and recent error-type breakdown); enabled `Usage`, `Costs`, and `Performance` links in `nav.ts` and registered lazy routes in `router.tsx`.
- Part 2 & Part 3 — Tests & Docs (`frontend/src/test/`, `docs/`):
  - Updated `layout.test.tsx` & `router.test.tsx`, extended `analytics-helpers-and-validators.test.ts`, and added `analytics-pages.test.tsx` verifying pure chart option safety (`renderMode: "richText"`, zero HTML/XSS tooltips, accessible `<details>` data tables), ECharts chunk isolation, interactive filters/pagination/states, zero console warnings/errors, and `vitest-axe` compliance (`69/69` Vitest tests passing). Updated `PROJECT_STATUS.md`, `ROADMAP.md`, `TODO.md`, `PROJECT_CONTEXT.md`, and `IMPLEMENTATION_LOG.md`.

---

## 2026-12-18 — Milestone 9b: Real-Provider Examples, Offline Contract Tests & M12b Follow-Ups

### Objectives
- Part 0 — Milestone 12b Follow-Ups (`docs/ARCHITECTURE_DECISIONS.md`, `frontend/src/app/router.tsx`):
  - Recorded read-only `kestrel` dev DB baseline counts without modification; added `ADR-049` (end-to-end `^\d+\.\d{8}$` money string invariant across backend, runtime contract guards, and `BigInt`/string form formatting) and `ADR-050` (seed timestamps capped `<= now` with proportional partial UTC current day) complementing `ADR-032`/`ADR-048`.
  - Converted `/dashboard`, `/api-keys`, `/pricing`, and `*` (`NotFoundPage`) in `router.tsx` to `React.lazy` with `<Suspense>` fallbacks while keeping `/login` and `/register` eager (`63/63` Vitest passing; entry JS reduced from `595.82 kB` / `181.47 kB` gzip to `502.65 kB` / `158.61 kB` gzip). Deferred JIT investigation to M12c.
- Part 1 & Part 2 — Standalone `examples/` Project & Offline Contract Tests (`examples/`):
  - Created `examples/` (`kestrel-examples`) `uv` workspace with path-editable `kestrel-client`, `openai`, `ollama`, `google-genai`, `pytest`, and `ruff` (`uv.lock` committed).
  - Implemented `common.py` (env-only configuration, `--fail`, exit codes `0`/`1`/`2`, fail-safe `flush()`/`close()`, zero secret/prompt/response logging) plus `openai_compatible_chat.py`, `ollama_native_chat.py`, `gemini_generate.py`, and concise `examples/README.md`.
  - Added 6 offline contract tests (`examples/tests/test_provider_contracts.py`) instantiating real `openai.types.chat.ChatCompletion`, `ollama.ChatResponse`, and `google.genai.types.GenerateContentResponse` objects wired to `httpx.MockTransport` verifying token counts, estimated fallback, provider/model/error status, privacy, `--fail`, and exit codes (`0`/`1`/`2`).
- Part 3–5 — CI Job, Local Ollama Check & Docs (`.github/workflows/ci.yml`, `docs/`):
  - Added `Examples: lint and tests` job (`uv sync --locked`, `ruff check .`, `ruff format --check .`, `pytest -ra`) in `.github/workflows/ci.yml`.
  - Verified local Ollama probe (`127.0.0.1:11434` running with only `nomic-embed-text:latest` embedding model, no chat model pulled -> live chat skipped cleanly). Updated status, roadmap, TODO, and implementation log.

---

## 2026-12-07 — Milestone 12b: Setup Pages (`/api-keys` & `/pricing`), Dashboard Polish & Seed Fixes

### Objectives
- Part 0 & Part 1 — M12a Follow-Ups & Demo Seed Fixes (`backend/`, `docs/`):
  - Updated `DEMO_MODEL_CATALOG` `source_url` to `https://example.com/kestrel-demo-prices` (`PRICING.md`, verified via `git grep`), updated `ADR-025` (routine refreshes & failed logins excluded from `audit_logs`; no email in `auth.login` details) and `docs/SECURITY.md` (load + reactive 401 single-flight refresh, not 80–90% timer).
  - Reconciled `cost_anomalies` Tier 1 `1,351.8 ms` EXPLAIN vs HTTP p95 in `docs/PERFORMANCE.md` on temporary `kestrel_perf` (`118,521` events): PostgreSQL LLVM JIT compilation adds ~423–615 ms due to inflated `35M` `generate_series` cross-join cost (`SET LOCAL jit = off` drops execution to `82.93 ms`), added `--endpoint` filter to `measure_analytics.py` + unit test, then dropped `kestrel_perf`.
  - Fixed `seed_demo.py` (`now` parameter, never emitting `occurred_at > now`, proportional current partial UTC day, ~2% baseline error rate + one 3h ~25% `google` spike 3d before `now`), verified with failing-then-passing tests (`239` backend tests) and `kestrel_ui` seeded verification (`future_events = 0`).
- Part 2 through Part 5 — Dashboard Polish & Setup Pages (`frontend/src/`):
  - Filled chart fallback option unit test coverage; updated `formatCompactNumber` (full integer `< 1,000,000`, `1.2M` `>= 1,000,000`), sparklines (`!point.partial`), equal-height 4-KPI cards with inline `· Partial`, top-right chart legends + end-of-axis `"UTC"` + hourly `>48h` dates, 5-col `Top models` stacked provider + `whitespace-nowrap`, and `"New"` deltas when `previous.requests === 0`.
  - Installed shadcn `dialog` & `alert-dialog` (no extra deps), mirrored API keys & pricing contracts with `contract.ts` validators, `URLSearchParams` API functions, `formatPricePer1M`, and pure `BigInt`/string form validators (`setupForms.ts`); built admin-only `/api-keys` (reveal-once component state, `gcTime: 0`, `reset()`, clipboard + fallback, AlertDialog revoke) and `/pricing` (read-only viewer vs admin create/prefill/backfill + safe `http/https` links).
- Part 6 through Part 8 — Tests, Live Check & Documentation (`frontend/`, `docs/`):
  - Added Vitest coverage (`layout`, `setup-validators-and-api`, `api-keys-page`, `pricing-page`: `63` passing Vitest tests, zero console errors/warnings, axe checks), ran extended `npm run test:live` (API key create/list/revoke, `demo-live` price, backfill, no future events) against `kestrel_ui` via Vite `:5173` proxy, dropped `kestrel_ui`, authored `docs/REAL_DATA_GUIDE.md` & `ADR-048`.

---

## 2026-12-05 — Milestone 12a: Dashboard Page & Part 0 Follow-Ups

### Objectives
- Part 0 — Milestone 11b Follow-Ups (`backend/`, `docs/`):
  - Fixed `app.cli.seed_demo` regression so `seed_demo` / `reset_demo` / CLI allow seeding any database when `APP_ENV=dev` and workspace slug starts with `demo-` (only `measure_analytics.py` retains `*_perf` DB guard), verified with failing-then-passing pytest cases (`235` backend tests).
  - Removed routine `auth.refresh` audit emission per ADR-025 and removed `email` from `auth.login` audit `details` (keeping `actor_user_id`), verified via failing-then-passing tests and updated `docs/AUDIT_ACTIONS.md` / `docs/SECURITY.md`.
  - Documented M11a/M11b specification differences (`openai`/`anthropic`/`google` + `demo-unpriced-preview`, `event_count`/`first_seen_at`/`last_seen_at`, `from_date`/`to_date`, `pricing.model_created`/`pricing.backfill` & no-op auditing) verified with `git grep`; appended Tier 2 scaling observations from `m11b_perf_tier2.json` (`1,373.44 ms` / `1,053.01 ms`) to `docs/PERFORMANCE.md` and recorded rules in `docs/PROJECT_CONTEXT.md`.
- Part 1 & Part 2 — Analytics API Layer & Dashboard UI (`frontend/src/`):
  - Mirrored analytics, usage, and pricing schemas into `src/lib/types.ts`, added `range.ts` (`parseRange`, `rangeToParams`, `isDemoWorkspace`), hand-written runtime contract validators (`ApiError` kind `"contract"` with `"Unexpected response from the server."`), `en-US` formatters (`formatUsd` 8-decimal validation + `<$0.0001` display), `deltaFor()` + `"neutral"` `DeltaBadge` polarity, and TanStack Query hooks keyed by range only.
  - Built `/dashboard` (`DashboardPage.tsx` & `features/dashboard/`) with URL `?range=` state, `Refresh` + `aria-live="polite"` UTC announcements, `demo-*` banner, 4 KPI StatCards with lazy Sparklines & coverage/`Partial`/unpriced/error-rate cues, stacked Requests chart & top 5 providers, Latency `p50`/`p95`/`p99` line chart & top 5 models, Recent requests (`All`/`Success`/`Failed`), per-card skeletons/empty/error+Retry states, onboarding state, `<details>` accessible data tables, pure `chartOptions.ts` (`renderMode: "richText"`), and `React.lazy` ECharts splitting (`dist/assets/useChartTheme-*.js`).
- Part 3 & Part 4 — Unit, Safety, A11y & Live Contract Tests (`frontend/src/test/`, `frontend/src/live/`):
  - Added `analytics-helpers-and-validators.test.ts`, `analytics-hooks.test.tsx`, and `dashboard.test.tsx` (`52` Vitest tests total, zero console warnings, XSS/text-only/no-HTML-formatter checks, axe across data/empty/error states).
  - Added excluded `npm run test:live` (`vitest.live.config.ts`) and verified invariants against scratch `kestrel_ui` seeded with 60,000 events via Vite `:5173` `/api` proxy, then dropped `kestrel_ui` cleanly leaving dev DB `kestrel` untouched.

---

## 2026-12-05 — Milestone 11b: Analytics API, Statement Timeouts & Performance Benchmarking

### Objectives
- Step 0 & Part 0 — Milestone 11a Reconciliation:
  - Restored stale IDE buffer `docs/PROJECT_CONTEXT.md` at the author's request; created disposable scratch database `kestrel_perf` leaving dev DB `kestrel` strictly read-only.
  - Collected missing M11a evidence (Alembic history, pytest collected IDs, Vitest list), authored `docs/AUDIT_ACTIONS.md` directly from `audit_service.record` call sites, reconciled `docs/PRICING.md`/`docs/SECURITY.md`, added `_perf` guard, `demo-summarizer` spike, and reset-only `--reset` behavior in `seed_demo.py`, verified Smoke 1 (`0.00009000` / `None`) + Seed CLI inside `kestrel_perf`, and confirmed `994bc17` JS bundle size (`500.44 kB`) already included M10b auth changes (unchanged dependencies to `HEAD`).
- Analytics API & Tests (`backend/app/modules/analytics/`, `backend/tests/test_analytics.py`):
  - Implemented `summary` (current vs previous period), `timeseries` (UTC-aligned `generate_series` zero-fill, `partial` edge flags, `hour<=14d` / `day<=92d`), `breakdown` (`by=provider|model|app`, 5 sort keys, `total_groups`, `share_of_requests`), `latency-distribution` (8 fixed buckets over successes), and `cost-anomalies` (trailing median baseline >= 3 active days).
  - Enforced bound-parameter SQL inside `analytics_query(db)` setting `statement_timeout='10s'` mapped to HTTP `503`.
  - Added 9 comprehensive PostgreSQL tests covering hand-verified math, `Asia/Karachi` TZ alignment, boundaries, `seed_demo` Python oracle parity, SQLi safety, tenant isolation, timeout `503`, and source scan confirming zero floats on money (`231` backend tests total).
- Benchmarking, Decision Rule & Documentation:
  - Built `app.cli.measure_analytics` (`_perf` + `APP_ENV=dev` guarded), seeded & benchmarked Tier 1 (`120k`) and Tier 2 (`600k`) in `kestrel_perf` with `EXPLAIN (ANALYZE, BUFFERS)`, recorded results in `docs/PERFORMANCE.md` (decision rule triggered no Migration `0006` because Tier 1 30d p95 stayed below `1,000 ms`), dropped `kestrel_perf`, confirmed dev DB counts identical to baseline, authored `docs/ANALYTICS.md` and `ADR-044`/`ADR-045`.

---

## 2026-12-05 — Milestone 11a: Model Pricing, Cost Snapshots, Backfill & Demo Seed CLI

### Objectives
- Step 0 & Part 0 — M10b Follow-Ups:
  - Restored 4 stale IDE buffers (`frontend/package.json`, `frontend/src/index.css`, `frontend/tsconfig.app.json`, `frontend/tsconfig.json`) at the author's request while preserving existing dev DB rows.
  - Removed `<div role="region">` wrapper in `dropdown-menu.tsx` (disabling axe `region` rule strictly for the detached portal open-menu test), switched `DesignSystemPage` swatch resolution to `useSyncExternalStore` + `MutationObserver` with swatch reactivity test (`36` Vitest tests passing), audited `dist` localStorage keys & copyright headers cleanly.
- Model Pricing, Cost Calculation & Backfill (`backend/app/modules/pricing/`, Migration `0005`):
  - Added `ModelPrice` (`model_prices`, Migration `0005`) with `UNIQUE (workspace_id, provider, model, effective_from)`, non-negative CHECK constraints, `source_url <= 2048` length constraint, `RESTRICT` workspace FK, and `SET NULL` user FK.
  - Implemented pure `Decimal` cost math (`compute_cost_usd`, `select_price`, `format_usd`), `GET/POST /api/v1/pricing/models`, `GET /api/v1/pricing/unpriced` (90-day default), and atomic SQL `POST /api/v1/pricing/backfill` capped at 50,000 rows (`more_available`).
  - Formatted all USD money outputs (`PriceRead`, `UsageEventRead`) as plain 8-decimal strings without exponent.
  - Wired `ingest_event()` to snapshot effective rates at ingest UTC calendar date (`cost_basis='list_price'` vs `'none'`).
- Demo Seed CLI & Verification (`backend/app/cli/seed_demo.py`, `backend/tests/`):
  - Built deterministic `seed_demo` CLI with `APP_ENV=dev`, `--confirm`, `KESTREL_DEMO_PASSWORD >= 12`, `demo-` prefix, 5,000-row chunked `ON CONFLICT DO NOTHING`, and workspace-scoped `--reset` guards.
  - Added `test_pricing_cost.py` (including 200-sample Python-vs-SQL parity), `test_pricing_api.py`, `test_ingest_pricing_backfill.py` (including 50,003-row batch cap test), `test_seed_demo.py`, and migration `0005` tests (`222` passing tests total).
  - Executed Live Smoke 1 & Live Smoke 2 cleanly against detached Uvicorn + dev PostgreSQL, verified zero secrets in logs, restored exact dev DB baseline, authored `docs/PRICING.md`, `ADR-042`, `ADR-043`, and updated documentation.

---

## 2026-12-04 — Milestone 10b: Frontend Authentication, Session Refresh & Auth Views

### Objectives
- Part 0 — Milestone 10a Follow-Ups:
  - Deleted stray `smoke.log`, confirmed `$env:TEMP\minia` removal, removed the global `react-hooks/set-state-in-effect` ESLint disable by replacing `useEffect` in `DesignSystemPage` with `useMemo`, aligned `@types/node` to `^24` (`24.19.4`), and recorded the ordered pre-push quality gate in `docs/PROJECT_CONTEXT.md`.
- Contract & API Session Client (`frontend/src/lib/types.ts`, `src/lib/api/`):
  - Mirrored backend Pydantic auth schemas (`TokenResponse`, `UserRead`, `MeResponse`, `RegisterRequest`, `LoginRequest`) manually with source annotations.
  - Built closure-only `tokenStore.ts`, safe `apiFetch` (15s timeout, 204/non-JSON handling, sanitized user-facing messages, 422 `fieldErrors`, single 401 refresh-and-retry excluding auth paths), `logoutRequest()`, and module-level single-flight `refreshSession()` with `navigator.locks` (`X-Kestrel-Client: web`, preserving session on transient 5xx/network outages via `RefreshUnavailableError`).
- Auth State, Route Guards & Pages (`src/app/`, `src/components/`, `src/pages/`):
  - Implemented StrictMode-safe `AuthProvider`, `safeNextPath` open-redirect guard, `RequireAuth` (`?next=` / `?reason=expired` / `"unavailable"` Retry view), `PublicOnly`, `AuthLayout`, `LoginPage` (`useDocumentTitle`, password toggle, focused `role="alert"`, password clear on error), `RegisterPage` (live `12–128` helper, 422/409/403 mapping, auto-login fallback), Topbar `UserMenu` (shadcn `DropdownMenu` with workspace, role `Badge`, `Sign out`, `Escape` focus restore), and personalized `DashboardPage`.
- Verification & Documentation:
  - Expanded Vitest suite to 35 passing tests across 9 files (`StrictMode` 1-refresh proof, 5-concurrent-401 1-refresh proof, storage/console leak scans, `safeNextPath`, page UX, `vitest-axe`), verified live Vite/FastAPI `/api` proxy (cookie survival, rotation, 403 missing header, 401 replay, 0 DB rows, closed ports, zero leaked secrets in logs), authored `ADR-040`/`ADR-041`, and updated docs.

---

## 2026-12-04 — Milestone 10a: Frontend Foundation, Design System & Part 0 Reconciliations

### Objectives
- Part 0 — Milestone 9a Review Follow-Ups:
  - Verified all existing release tag hashes against `git ls-remote --tags origin` and `git show-ref --tags`, confirming the earlier report hash differences were report-typing artifacts (fixed via `$env:TEMP\evidence\` redirection discipline).
  - Reviewed `.github/workflows/ci.yml` diff against `21a8020` (strictly additive `sdk` job) and itemized every step of the CI run.
  - Reconciled `kestrel-client` (`sdk/python/`) against the specification (`record()`, `usage_from_openai`, `usage_from_ollama`, `usage_from_gemini` with Gemini REST camelCase fallback + snake_case SDK attributes, tests with dict/object fakes, and 5-second exit delay limit in `sdk/python/README.md`).
- Design Tokens & Specification (`docs/UI_SPEC.md`, `frontend/src/styles/tokens.css`):
  - Extracted reference visual values cleanly into `$env:TEMP\minia\` without copying markup/assets/classes, then deleted `$env:TEMP\minia\`.
  - Documented deliberate WCAG AA adjustments (secondary text `#5e6275`, light/dark muted foreground `#5f6368` / `#98a0a8`, dark focus ring `#858af0`, soft semantic badge pairs).
- Frontend Scaffold, Components & Charts (`frontend/`):
  - Scaffolded Vite 8 + React 19 + TypeScript strict (`noUncheckedIndexedAccess`) + Tailwind CSS v4 + shadcn/ui (`Button`, `Card`, `Badge`) + self-hosted `@fontsource/ibm-plex-sans` + Apache ECharts + TanStack Query + React Router.
  - Implemented flicker-free external `public/theme-init.js`, `ThemeProvider`, `AppShell`, `Sidebar`, `Topbar`, `PageHeader`, `StatCard`, `DeltaBadge`, `RangeTabs`, `Sparkline`, `ChartCard`, `SimpleTable`, `ProgressBarList`, `EmptyState`, `ErrorState`, `StatusDot`, `Skeleton`, `DashboardPage`, `NotFoundPage`, and dev-only `DesignSystemPage` (`buildRoutes(import.meta.env.DEV)`).
- Verification & CI:
  - Added 18 Vitest tests across 6 files (theme, storage failures, sidebar/mobile Escape drawer, delta polarity, wrapping labels, arrow-key tabs, hex-scan guard, WCAG contrast calculation, `/api` proxy target, route exclusion, `vitest-axe` zero violations).
  - Added `Frontend: lint, typecheck, tests, build` CI job to `.github/workflows/ci.yml` (`actionlint` exit 0), verified production bundle excludes `"Sample data"` and external URLs, and verified live `/api` Vite proxy against backend up (401) and stopped (502) with clean teardown.

---

## 2026-12-04 — Milestone 9a: Python Client SDK (`kestrel-client`) & 422 Sanitization

### Objectives
- Part 0 — Milestone 8 Follow-Ups:
  - Verified `.gitleaksignore` contains strictly the two scoped historical commit `041936d` fingerprints and added local `ghcr.io/gitleaks/gitleaks:latest` scan to pre-push quality gate.
  - Added global `RequestValidationError` exception handler in `app/main.py` stripping `"input"`, `"ctx"`, and `"url"` from HTTP 422 responses (ADR-034) with failing-then-passing tests in `backend/tests/test_validation_sanitization.py`.
- SDK Implementation (`sdk/python/` `kestrel-client` v0.1.0):
  - Independent `uv` package (`requires-python >= 3.10`, runtime dep `httpx` only, zero backend imports).
  - Implemented `KestrelClient`, `Call`, `track()`, `record()`, `flush()`, `close()`, `stats()`, `from_env()`, per-client `atexit` hook, key masking, plain-HTTP remote warning, and disabled mode.
  - Implemented bounded background `Transport` with retries on network errors/429/5xx reusing `idempotency_key`, 401 disablement, rate-limited sanitized 422 warnings, and clean pending-event accounting on interrupted `close()`.
  - Implemented normalization (`_validation.py`) and duck-typed provider usage extractors (`usage_from_openai`, `usage_from_ollama`, `usage_from_gemini`, `estimate_tokens`).
- Tests, Contract Verification & CI:
  - 20 SDK unit tests in `sdk/python/tests/` (config, tracking, extractors, non-blocking, bounded queue, retries, masking).
  - Wired `kestrel-client` as editable dev dependency in `backend/pyproject.toml` and added `backend/tests/test_sdk_contract.py` against real FastAPI + PostgreSQL (total 196 backend tests).
  - Added `SDK: lint and tests` job to `.github/workflows/ci.yml` validated with `actionlint`.
  - Executed live E2E verification and server-stopped / wrong-key failure drills against running uvicorn, confirming 0 dev DB rows and 0 leaks.

---

## 2026-12-03 — Milestone 8: API Keys & Telemetry Ingestion API

### Objectives
- Part 0 — Milestone 7 Review Follow-Ups:
  - Fixed reuse detection in `app/modules/auth/sessions.py` so `auth.refresh_reuse_detected` fires **only** when a rotated token (`revoked_at` set AND `replaced_by_id` set) is replayed; tokens revoked by logout, deactivation, admin password reset, or self password change (`replaced_by_id` NULL) return `401` with zero family side-effects or reuse audit rows. Reproduced via 4 failing tests prior to fixing.
  - Verified audit tie ordering when `created_at` shares PostgreSQL transaction start `now()` (`test_audit_log_order_tie_created_at_newest_first`).
  - Audited `scripts/secret_scan.py` (confirmed 4 regex patterns + 1 tracked `.env` rule) and deleted stale merged branches `milestone/00-bootstrap` and `milestone/01-docker-postgres` from local and `origin`.
- Schema & Migration 0004 (`api_keys`, `usage_events`):
  - Implemented `ApiKey` (`UUID`, `CHAR(64)` unique `key_hash`, `ON DELETE RESTRICT` workspace, `ON DELETE SET NULL` creator) and `UsageEvent` (`BIGINT IDENTITY`, CHECK constraints, descending composite indexes, and partial unique index `uq_usage_events_workspace_id_idempotency_key`). Omitted `provider_connection_id` until Milestone 13.
  - Autogenerated and verified migration `0004_create_api_keys_and_usage_events.py` with clean downgrade and zero `alembic check` drift.
- API Keys Module (`app/modules/api_keys/`):
  - Implemented `kst_` 256-bit generator and SHA-256 hasher (`security.py`), workspace-scoped `ApiKeyRepository`, service enforcing 20 active keys under workspace lock and idempotent revocation, admin CRUD router (`/api/v1/api-keys*`), and `get_api_key_principal` enforcing early prefix/length rejection, throttled 1-minute `last_used_at` SQL updates, and strict JWT/API-key separation.
- Ingest & Usage Feed (`app/modules/ingest/`, `app/modules/usage/`):
  - Implemented `POST /api/v1/ingest/events` with `extra="forbid"` privacy protection, bounded timezone-aware `occurred_at`, server-computed `total_tokens`, NULL pricing (`cost_basis="none"`), and PostgreSQL `INSERT ... ON CONFLICT DO NOTHING ... RETURNING id` idempotency (`201 created` vs `200 duplicate`).
  - Implemented `GET /api/v1/usage/events` for authenticated workspace users with exact filters, pagination, and `(occurred_at DESC, id DESC)` ordering.
- Verification & Documentation:
  - Expanded test suite to 193 passing tests on real PostgreSQL (including two-thread `Barrier` concurrency race test for idempotency), ran detached uvicorn live smoke drill with zero log leaks and 0-row teardown, authored `docs/INGEST_API.md`, `ADR-032`, `ADR-033`, security updates, and Milestone 8 learning notes.

---

## 2026-11-26 — Milestone 7: User Management, Concurrency Protection & Password Lifecycle

### Objectives
- Part 0 — Review Follow-Ups & CI Negative Probe:
  - Redo CI negative probe on dedicated branch `ci-test/negative-pytest`: added typed probe test triggering `pytest.fail()`, confirmed local ruff lint/format cleanly passed, pushed to remote, polled GitHub Actions CI Run ID `45847914172` confirming failure exclusively in `Run test suite` step while all other steps succeeded; deleted remote and local probe branch.
  - Test mapping checklist: verified all 10 checklist test categories against 112 collected pytest node IDs (0 gaps).
  - Secret scanner audit: verified `scripts/secret_scan.py` contains exactly 4 patterns (`sk-`, `AIza`, `gsk_`, `-----BEGIN ...`) and 1 tracked `.env` rule with zero extra patterns.
  - Dependency vulnerability scan: exported dependencies and ran `pip-audit`, confirming 0 known vulnerabilities.
- Foundations & Concurrency Helpers (Commit 2):
  - Added recursive `_validate_details` in `audit/service.py` checking nested dicts, lists, sets, and tuples for forbidden credential substrings.
  - Added `revoke_all_user_tokens(db, user_id) -> int` in `auth/sessions.py` for atomic multi-session termination.
  - Added `lock_workspace(db, workspace_id)` in `core/tenancy.py` executing `SELECT id FROM workspaces WHERE id = :id FOR UPDATE`.
  - Added `get_for_update(user_id)` and `count_active_admins()` to `UserRepository`.
- User Management Module (Commit 3):
  - Created `backend/app/modules/users/`: schemas (`CreateUserRequest`, `UpdateUserRequest`), service (`create_user`, `get_user`, `update_user`, `LastAdminError`, `UserNotFound`), and router (`POST /api/v1/users`, `GET /api/v1/users`, `GET /api/v1/users/{user_id}`, `PATCH /api/v1/users/{user_id}`).
  - Enforced last-active-admin invariant under workspace row lock.
  - Deleted legacy `auth/users_router.py`. Registered domain exception handlers in `app/main.py`.
- Password Lifecycle & Session Revocation (Commit 4):
  - Added admin password reset (`PUT /api/v1/users/{user_id}/password`) invoking `revoke_all_user_tokens`.
  - Added self-service password change (`POST /api/v1/auth/change-password`) with `current_password` verification, `SamePasswordError` prohibition, cookie clearance, and session revocation.
  - Registered HTTP 400 exception handlers in `main.py` for credential update errors.
- Test Suite & Concurrency Verification (Commit 5):
  - Created `backend/tests/test_users_api.py` (21 tests) covering CRUD, role/active mutations, last-admin protection, admin resets, change-password, and log safety.
  - Created `backend/tests/test_users_concurrency.py` (2 tests) verifying SQL row lock semantics and executing a real two-admin simultaneous demotion race test via `threading.Barrier` across concurrent DB sessions (exactly 1 succeeds, 1 receives 409 Conflict, 1 active admin remains).
  - Added recursive audit guard tests and session revocation tests (total 137 tests passing).
- Verification & Clean Teardown:
  - Verified pre-smoke dev DB isolation (0 rows).
  - Executed live smoke drill (`run_smoke.py`) with detached uvicorn against dev database covering all 10 smoke steps.
  - Inspected captured server logs: zero secret, password, or token leaks.
  - Cleaned up dev DB rows in FK-safe order (confirmed 0 rows across `workspaces`, `users`, `refresh_tokens`, `audit_logs`). Confirmed port 8000 closed.
- Documentation & ADRs (Commit 6):
  - Recorded ADR-030 (user deactivation, workspace row lock on last admin, 404 tenant isolation).
  - Recorded ADR-031 (session revocation on password changes/resets, 400 for incorrect current password).
  - Updated `docs/SECURITY.md`, `backend/README.md`, `README.md`, roadmap, status, context, and learning notes.

### Files Created & Modified
- `backend/app/core/tenancy.py`: Added `lock_workspace`.
- `backend/app/modules/audit/service.py`: Added recursive `_validate_details`.
- `backend/app/modules/auth/repository.py`: Added `get_for_update` and `count_active_admins`.
- `backend/app/modules/auth/router.py`: Added `POST /change-password` endpoint.
- `backend/app/modules/auth/service.py`: Added `change_password`, `IncorrectCurrentPassword`, `SamePasswordError`.
- `backend/app/modules/auth/sessions.py`: Added `revoke_all_user_tokens`.
- `backend/app/modules/users/__init__.py`: Module initialization.
- `backend/app/modules/users/router.py`: User management router.
- `backend/app/modules/users/schemas.py`: `CreateUserRequest`, `UpdateUserRequest`, `SetPasswordRequest`.
- `backend/app/modules/users/service.py`: User lifecycle, last-admin lock enforcement, admin password reset.
- `backend/app/main.py`: Updated router imports and exception handlers.
- `backend/tests/test_users_api.py`: 21 user management unit and integration tests.
- `backend/tests/test_users_concurrency.py`: Concurrency race condition tests.
- `backend/tests/test_audit.py`: Added recursive audit sanitization tests.
- `backend/tests/test_sessions.py`: Added `test_revoke_all_user_tokens`.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-030 and ADR-031.
- `docs/SECURITY.md`: Added User Management section and updated gaps table.
- `backend/README.md`, `README.md`: Updated endpoints, descriptions, and test counts.
- `docs/ROADMAP.md`, `docs/PROJECT_STATUS.md`, `docs/PROJECT_CONTEXT.md`, `docs/TODO.md`: Updated project tracking.
- `docs/LEARNING_NOTES.md`: Added Milestone 7 notes and interview Q&As.

---

### Objectives
- Close Milestone 5b review gaps: review test suite against checklist, add `test_audit_log_order_newest_first` to `backend/tests/test_audit.py`.
- Implement in-repo standard-library secret scanner `scripts/secret_scan.py`:
  - Search tracked files using `git grep -nIE` across sensitive patterns (DB passwords, JWT secret keys, API key prefixes `sk-`, `AIza`, `gsk_`, private keys).
  - Verify absence of forbidden `.env*` files in repository tracking.
  - Safe reporting: output only file paths, line numbers, and pattern names; never print secret content.
  - Implement automated test suite in `backend/tests/test_secret_scan_script.py` with runtime synthetic fake tokens.
- Implement GitHub Actions CI workflow in `.github/workflows/ci.yml`:
  - Triggers on push to `main` and temporary test branches (`ci-test/**`), pull requests, and `workflow_dispatch`.
  - Concurrency group `ci-${{ github.ref }}` with `cancel-in-progress: true`.
  - Least-privilege permissions: `permissions: contents: read`.
  - `backend` job: Ubuntu runner, real PostgreSQL 17 Docker service container (`postgres:17`) bound to `127.0.0.1:5432` with `pg_isready` healthcheck; deterministic `astral-sh/setup-uv@v10.4.0` with `uv.lock` caching; `uv sync --locked`; dynamically generated and masked `JWT_SECRET_KEY` via `::add-mask::`; `uv run ruff check .`; `uv run ruff format --check .`; `uv run alembic upgrade head`; `uv run alembic check`; `uv run pytest -ra`.
  - `secrets` job: Full git history checkout (`fetch-depth: 0`), in-repo `python scripts/secret_scan.py`, and `gitleaks/gitleaks-action@v3`.
  - `dependency-audit` job: Advisory dependency vulnerability scan (`continue-on-error: true`) with `uv export` and `uvx pip-audit`.
- Validate workflow file syntax locally using `rhysd/actionlint:latest` Docker container.
- Push to `main`, poll initial CI run, and verify complete green execution.
- Execute negative probe test on temporary branch `ci-test/negative`: confirm deliberate failure on broken test, verify `secrets` and `dependency-audit` jobs succeed, delete branch.
- Add CI workflow badge to `README.md`, update security documentation, record ADR-028 and ADR-029, and document learning notes.

### Files Created & Modified
- `scripts/secret_scan.py`: Standard-library secret scanning script.
- `backend/tests/test_secret_scan_script.py`: Secret scanner unit and integration tests.
- `backend/tests/test_audit.py`: Added `test_audit_log_order_newest_first`.
- `backend/pyproject.toml`: Added `S603` and `S607` per-file ignores for tests.
- `.github/workflows/ci.yml`: GitHub Actions CI pipeline configuration.
- `README.md`: Added CI status badge and Continuous Integration section.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-028 (CI workflow) and ADR-029 (Secret scanning and advisory dependency auditing).
- `docs/SECURITY.md`: Updated secret scanning and dependency vulnerability scanning statuses; added action pinning roadmap.
- `docs/LEARNING_NOTES.md`: Added Milestone 6 learning notes and 4 interview Q&As.
- `docs/ROADMAP.md`, `docs/PROJECT_STATUS.md`, `docs/PROJECT_CONTEXT.md`, `docs/TODO.md`: Updated project tracking.

---

## 2026-11-26 — Milestone 5b: Corrective Schema Fix & Audit Logs Rebuild (Migration 0003)

### Objectives
- Reproduce the `request_id` truncation bug first: write failing tests proving that valid 64-character and 37-character `X-Request-ID` headers are truncated by the database and service.
- Implement migration `0003_rebuild_audit_logs_to_match_schema_design.py` hand-crafted with Alembic `op.*` operations:
  - Add data loss safeguard aborting with `RuntimeError` if existing records exist.
  - Drop 0002 `audit_logs` table and indexes.
  - Recreate canonical `audit_logs`: `BIGINT GENERATED ALWAYS AS IDENTITY` primary key, `ON DELETE RESTRICT` on `workspace_id`, `ON DELETE SET NULL` on `actor_user_id`, `actor_type IN ('user', 'api_key', 'system')`, `request_id VARCHAR(64)`, `details JSONB NOT NULL DEFAULT '{}'::jsonb`, and composite indexes on `(workspace_id, created_at DESC)` and `(workspace_id, action)`.
  - Downgrade recreates exact 0002 shape.
- Update `AuditLog` SQLAlchemy model, `audit_service.record(...)`, `AuditLogRead` schema, repository, and auth caller modules (`service.py`, `sessions.py`, `router.py`). Remove all code attempting to store `ip_address` or `user_agent` until a trusted reverse-proxy design exists.
- Add comprehensive automated test coverage on real PostgreSQL:
  - Verify Part 1 request_id tests now pass.
  - Verify `audit_logs` constraints: BIGINT identity increments, `actor_type` check constraint, `details` NOT NULL and default, FK `RESTRICT` on workspace delete, FK `SET NULL` on user delete, inspector schema validation.
  - Verify `refresh_tokens` constraints: unique `token_hash`, `expires_at > issued_at`, cascade on user delete, `replaced_by_id` SET NULL, cookie attributes and Secure flag resolution, raw token absence in DB, garbage cookie 401, inactive user family revocation, multi-session logout isolation, log safety.
  - Verify migration 0003 lifecycle: upgrade head, step-downgrade to 0002, abort upgrade if rows exist, downgrade to base, re-upgrade to head.
- Documentation updates: ADR-027, `docs/DATABASE_SCHEMA.md` with accepted deviations for refresh_tokens, `docs/SECURITY.md`, `docs/LEARNING_NOTES.md` (< 25 lines with 2 interview Q&As), roadmap, status, context, and log.

### Files Created & Modified
- `backend/migrations/versions/0003_rebuild_audit_logs_to_match_schema_design.py`: Hand-crafted migration rebuilding `audit_logs` with data-loss abort guard.
- `backend/app/modules/audit/models.py`: Updated `AuditLog` model to match canonical schema.
- `backend/app/modules/audit/schemas.py`: Updated `AuditLogRead` schema.
- `backend/app/modules/audit/service.py`: Updated `record(...)` signature, sanitization, and request_id handling.
- `backend/app/modules/auth/service.py`: Updated audit event recording parameters; removed `ip_address` and `user_agent`.
- `backend/app/modules/auth/sessions.py`: Updated audit recording, family revocation for inactive users.
- `backend/app/modules/auth/router.py`: Removed passing `ip_address` and `user_agent` to auth services.
- `backend/tests/test_audit.py`: Added 64-char/37-char reproduction tests and 6 constraint/inspector tests.
- `backend/tests/test_sessions.py`: Added 10 constraint, cookie attribute, multi-session, and log safety tests.
- `backend/tests/test_migrations.py`: Added migration 0003 abort-with-rows, downgrade, and re-upgrade test.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-027.
- `docs/DATABASE_SCHEMA.md`: Updated `audit_logs` catalog and definition; added accepted deviations note for `refresh_tokens`.
- `docs/SECURITY.md`: Updated Audit Log and Multi-Tenant Isolation sections.
- `docs/LEARNING_NOTES.md`: Added Milestone 5b notes with 2 interview Q&As.
- `docs/PROJECT_STATUS.md`, `docs/PROJECT_CONTEXT.md`, `docs/ROADMAP.md`, `docs/TODO.md`: Updated project tracking.

---

## 2026-11-26 — Milestone 5: Sessions, Refresh Token Rotation, Reuse Detection & Audit Trail

### Objectives
- Complete Milestone 4 review follow-ups: close test gaps in `test_auth_security.py` (alg none, wrong iss, wrong aud, missing exp) and `test_auth_api.py` (pw > 128 chars, identical 401s, spy test for dummy-hash verification, case-insensitive login email, deleted user 401, demoted admin 403, /users pagination, log safety test), refine ADR-020 title, add ADR-023, and update `docs/DATABASE_SCHEMA.md`.
- Add session settings and code constants: `REFRESH_COOKIE_NAME = "kestrel_refresh"`, `REFRESH_COOKIE_PATH = "/api/v1/auth"`, `CSRF_HEADER_NAME = "X-Kestrel-Client"`, `CSRF_HEADER_VALUE = "web"`, `refresh_token_days` (1..30, default 7), `cookie_secure` with auto-resolution via `is_cookie_secure`.
- Define `RefreshToken` model in `app/modules/auth/models.py` with foreign keys, family ID, expiration check constraints, and helper properties (`is_expired`, `is_revoked`, `is_active`).
- Create `app/modules/audit/` module with `AuditLog` model with composite indexing on `(workspace_id, created_at DESC)` and `(workspace_id, action)`.
- Register models in `app/core/models_registry.py` and autogenerate migration `0002_create_refresh_tokens_and_audit_logs.py`.
- Implement `audit_service.record(...)` with structlog `request_id` extraction, transaction alignment, and defense-in-depth sanitization of sensitive keys.
- Implement `AuditLogRepository` and `GET /api/v1/audit-logs` endpoint (AdminUser only).
- Implement refresh token session service (`app/modules/auth/sessions.py`): `issue_refresh_token`, `rotate_refresh_token` with reuse detection revoking the entire token family, and idempotent `revoke_family_by_token`.
- Wire audit events into registration (`auth.register`), authentication (`auth.login`), rotation (`auth.refresh`), reuse detection (`auth.refresh_reuse_detected`), and logout (`auth.logout`).
- Add cookie management helper functions and update endpoints (`POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`) with `X-Kestrel-Client` CSRF protection and cookie clearance on errors.
- Author comprehensive test suites (`test_sessions.py`, `test_audit.py`, `test_migrations.py`) reaching 87 automated tests running against real PostgreSQL with 100% pass rate.
- Author documentation: `docs/ROADMAP.md` (Milestones 1–19), `docs/SECURITY.md` (Sessions, Audit Log, Frontend Contract, updated gaps), ADR-024..026, and schema docs.

### Files Created & Modified
- `backend/app/core/config.py`: Added session constants and settings fields (`refresh_token_days`, `cookie_secure`, `is_cookie_secure`).
- `backend/app/modules/auth/models.py`: Added `RefreshToken` model with cascade delete and helper properties.
- `backend/app/modules/audit/models.py`: Added `AuditLog` entity with composite indexing.
- `backend/app/core/models_registry.py`: Centralized model discovery registry for Alembic.
- `backend/migrations/versions/0002_create_refresh_tokens_and_audit_logs.py`: Migration creating `refresh_tokens` and `audit_logs` tables and indexes.
- `backend/app/modules/auth/security.py`: Added `generate_refresh_token` and `hash_refresh_token`.
- `backend/app/modules/audit/schemas.py`: Added `AuditLogRead` Pydantic model.
- `backend/app/modules/audit/service.py`: Audit recording service with defense-in-depth key sanitization.
- `backend/app/modules/audit/repository.py`: Tenant-scoped `AuditLogRepository`.
- `backend/app/modules/audit/router.py`: `GET /api/v1/audit-logs` endpoint.
- `backend/app/modules/auth/sessions.py`: Session management, rotation, reuse detection, and family revocation.
- `backend/app/modules/auth/service.py`: Wired audit events into `register` and `authenticate`, removed internal commit from authenticate.
- `backend/app/modules/auth/router.py`: Added refresh cookies, `/refresh`, `/logout`, and CSRF protection.
- `backend/app/main.py`: Registered audit router and handlers for `InvalidRefreshToken` and `RefreshTokenReused`.
- `backend/tests/test_sessions.py`: 10 integration tests for cookies, rotation, reuse detection, and logout.
- `backend/tests/test_audit.py`: 7 integration tests for audit recording, defense-in-depth, RBAC, and tenancy isolation.
- `backend/tests/test_migrations.py`: Added migration 0002 step-downgrade and re-upgrade tests.
- `docs/ROADMAP.md`: Created complete 19-milestone project roadmap.
- `docs/SECURITY.md`: Added Sessions, Audit Log, and Frontend Contract sections; updated gaps table.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-024, ADR-025, and ADR-026.
- `docs/DATABASE_SCHEMA.md`: Marked migration 0002 implemented.
- `backend/README.md` & `README.md`: Updated layout, endpoints, and test counts.
- `docs/PROJECT_STATUS.md`, `docs/PROJECT_CONTEXT.md`, `docs/LEARNING_NOTES.md`, `docs/TODO.md`: Updated tracking.

---

## 2026-11-26 — Milestone 4: Authentication Core & Workspace-Scoped Multi-Tenancy

### Objectives
- Complete Milestone 3 Part 0 follow-ups: resolve Alembic deprecation warnings via `path_separator = os`, verify 100% naming convention alignment, prove dev-database isolation after full pytest suite run, verify zero credentials in `alembic.ini`.
- Add `argon2-cffi`, `pyjwt`, and `email-validator` dependencies to `pyproject.toml` and `uv.lock`.
- Extend `Settings` with `jwt_secret_key` (`SecretStr`, >= 32 chars, forbids `change_me`), `access_token_minutes` (1..60), `registration_enabled`, and immutable code constants (`HS256`, `kestrel`, `kestrel-api`).
- Append random 64-character URL-safe `JWT_SECRET_KEY` to local `.env` and configure dynamic session generation in `tests/conftest.py`.
- Implement `WorkspaceScopedRepository` (`app/core/tenancy.py`) as central multi-tenant isolation mechanism (ADR-022).
- Implement cryptographic utilities (`app/modules/auth/security.py`): Argon2id password hashing, timing-equalized dummy hash verification, JWT access token generation, and secure token decoding.
- Implement Pydantic auth schemas (`app/modules/auth/schemas.py`) with `extra="forbid"` for mass-assignment protection.
- Implement `UserRepository` and scoped/unscoped lookup functions (`app/modules/auth/repository.py`).
- Implement registration and authentication services (`app/modules/auth/service.py`) with domain exceptions and secure structlog events.
- Implement route dependencies (`app/modules/auth/dependencies.py`): `CurrentUser` and `AdminUser` with database-backed live authorization (ADR-021).
- Implement FastAPI routers (`/api/v1/auth` and `/api/v1/users`) and register domain exception handlers in `app/main.py`.
- Author comprehensive test suites covering security utilities, tenant isolation, and API endpoints (53 passing tests).
- Author `docs/SECURITY.md` and ADR-020 through ADR-022.

### Files Created & Modified
- `backend/app/core/tenancy.py`: `WorkspaceScopedRepository` multi-tenant base class.
- `backend/app/modules/auth/security.py`: Argon2id password hashing and JWT token handlers.
- `backend/app/modules/auth/schemas.py`: Pydantic request/response schemas with extra="forbid".
- `backend/app/modules/auth/repository.py`: Tenant-scoped `UserRepository` and unscoped auth lookups.
- `backend/app/modules/auth/service.py`: Registration and authentication services with timing mitigation.
- `backend/app/modules/auth/dependencies.py`: `get_current_user` and `require_admin` FastAPI dependencies.
- `backend/app/modules/auth/router.py`: Endpoints for `/register`, `/login`, and `/me`.
- `backend/app/modules/auth/users_router.py`: Administrative `/users` endpoint.
- `backend/app/main.py`: Domain exception handlers and `/api/v1` router inclusion.
- `backend/app/core/config.py`: Settings model with JWT secret validator and immutable constants.
- `backend/app/modules/auth/models.py`: Added relationship to `Workspace`.
- `backend/alembic.ini`: Added `path_separator = os` to eliminate deprecation warning.
- `backend/pyproject.toml` & `backend/uv.lock`: Pinned argon2-cffi, pyjwt, email-validator.
- `backend/tests/conftest.py`: Configured ephemeral dynamic JWT secret for test sessions.
- `backend/tests/test_config.py`: Added JWT secret validation and bounds tests.
- `backend/tests/test_auth_security.py`: Unit tests for password hashing and token claims.
- `backend/tests/test_tenancy.py`: Multi-tenant isolation and repository scoping tests.
- `backend/tests/test_auth_api.py`: Integration tests for auth routes, RBAC, and error mappings.
- `docs/SECURITY.md`: Comprehensive security architecture, threat model, and gap roadmap.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-020, ADR-021, and ADR-022.
- `backend/README.md` & `README.md`: Updated architecture layout, endpoints table, and status.
- `docs/PROJECT_STATUS.md` & `docs/PROJECT_CONTEXT.md`: Marked Milestone 4 complete.
- `docs/LEARNING_NOTES.md` & `docs/TODO.md`: Added Milestone 4 learning notes and next milestone tasks.

### Decisions & Deviations
- *ImmatureSignatureError on Token Decoding*: Fixed `test_create_access_token_claims_and_exclusion` to use `datetime.now(UTC) - timedelta(seconds=1)` so pyjwt doesn't reject future-dated timestamps against system clock during `iat` validation.
- *Ruff N818 and S105/S106 Exceptions*: Applied `# noqa: N818` to domain exceptions `RegistrationDisabled`, `EmailAlreadyRegistered`, and `InvalidCredentials` as specified by prompt requirements, and `# noqa: S105/S106` to standard OAuth2 `token_type="bearer"` schema attributes.

---

## 2026-11-26 — Milestone 3: Database Schema Design, Alembic Migrations & Identity Models

### Objectives
- Perform Milestone 2 review housekeeping: diagnose Starlette deprecation warning, add `test_docs_exposure.py` verifying `/docs` and `/redoc` return 404 in prod, and update ADR-004 to reflect SQLAlchemy 2.x typed API.
- Author complete database schema design document (`docs/DATABASE_SCHEMA.md`) cataloging all 11 relational tables, conventions, constraints, and Mermaid ERD.
- Initialize Alembic migration framework (`alembic.ini`, `migrations/env.py`, `script.py.mako`) integrated with dynamic Pydantic configuration.
- Implement SQLAlchemy 2.0 base architecture (`Base`, `NAMING_CONVENTION`, `UUIDPrimaryKeyMixin`, `TimestampMixin`).
- Implement `Workspace` and `User` models with `Role` enum, strict check constraints, foreign keys, and indexes.
- Author centralized metadata discovery in `app/core/models_registry.py` and generate first migration `0001_create_workspaces_and_users.py`.
- Establish test database fixtures in `tests/conftest.py` with automatic `kestrel_test` provisioning, migration to `head`, and transactional savepoint rollback per test.
- Author model constraint tests (`tests/test_models_workspaces_users.py`) and migration lifecycle tests (`tests/test_migrations.py`) using throwaway database `kestrel_migration_test`.
- Execute verification drills: `alembic upgrade head`, `alembic current`, `alembic history`, `alembic check` (0 drift), schema inspection via psql, and `downgrade base` / `upgrade head` cycle.
- Author ADR-016 (UUIDv4), ADR-017 (VARCHAR+CHECK), ADR-018 (Alembic & Test DB), and ADR-019 (SHA-256 vs Argon2id).

### Files Created & Modified
- `docs/DATABASE_SCHEMA.md`: Full catalog of 11 tables, constraints, index strategy, and ERD.
- `backend/alembic.ini`: Alembic migration configuration.
- `backend/migrations/env.py`: Environment script with programmatic URL injection bypassing interpolation bugs.
- `backend/migrations/script.py.mako`: Migration template.
- `backend/migrations/versions/0001_create_workspaces_and_users.py`: First migration script.
- `backend/app/core/base.py`: Declarative base with explicit PostgreSQL naming conventions and mixins.
- `backend/app/core/models_registry.py`: Central registry importing all models for Alembic discovery.
- `backend/app/modules/workspaces/models.py`: Workspace SQLAlchemy model.
- `backend/app/modules/auth/models.py`: User SQLAlchemy model and Role enum.
- `backend/tests/conftest.py`: Test fixtures for `kestrel_test` and transactional savepoint rollback.
- `backend/tests/test_docs_exposure.py`: API docs route exposure tests across environments.
- `backend/tests/test_models_workspaces_users.py`: Constraint, relationship, and default tests for Workspace and User.
- `backend/tests/test_migrations.py`: Migration lifecycle and drift tests with throwaway DB.
- `backend/pyproject.toml` & `backend/uv.lock`: Added `alembic` (v1.20.1) dependency.
- `backend/README.md`: Documented Alembic migration commands and test DB strategy.
- `README.md`: Added database migration instructions and updated status.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-016 through ADR-019.
- `docs/PROJECT_STATUS.md`: Marked Milestone 3 complete.
- `docs/PROJECT_CONTEXT.md`: Updated milestone status and backend layout.
- `docs/LEARNING_NOTES.md`: Added Milestone 3 learning notes.
- `docs/TODO.md`: Ticked Milestone 3 and refined Milestone 4.

### Decisions & Deviations
- *Alembic URL Escaping*: Instead of setting `config.set_main_option("sqlalchemy.url", ...)`, which fails when passwords contain `%` characters due to ConfigParser interpolation, we pass the URL via `config.attributes["sqlalchemy_url"] = ...` and read it in `env.py`.
- *Savepoint Test Nesting*: When testing constraint violations with `pytest.raises(IntegrityError)`, `db_session.add()` and `db_session.flush()` must occur inside `with pytest.raises(IntegrityError), db_session.begin_nested():` so that `begin_nested()` creates the savepoint before the auto-flush and safely catches the constraint error.
- *Native UUID Default*: Used native PostgreSQL 13+ `gen_random_uuid()` as server default, avoiding additional extensions like `pgcrypto` or `uuid-ossp`.

---

## 2026-11-26 — Milestone 2: Backend Skeleton & Operational Probes

### Objectives
- Transition development workflow to direct-to-main with milestone tags and automated pre-push quality gates (ADR-015).
- Establish `uv` tooling with `pyproject.toml` and deterministic `uv.lock` for backend dependencies (ADR-013).
- Implement FastAPI application factory (`create_app`), Pydantic Settings with `SecretStr` password masking, and Structlog logging.
- Implement `RequestIdAndLoggingMiddleware` extracting, validating, and generating `X-Request-ID`, and logging access duration.
- Implement lazy database connection module (`app/core/db.py`) with connection pooling and `get_db` session dependency.
- Expose unversioned liveness (`GET /health`) and readiness (`GET /health/ready`) probes at the server root (ADR-014).
- Author automated pytest suite running against real PostgreSQL container with 100% pass rate.
- Execute live server verification and failure drill (stopping/starting PostgreSQL) with explicit timeouts.

### Files Created & Modified
- `backend/pyproject.toml`: Project metadata, dependencies, ruff, and pytest configurations.
- `backend/uv.lock`: Deterministic dependency lockfile.
- `backend/app/main.py`: `create_app()` factory, middleware registration, and router inclusion.
- `backend/app/core/config.py`: Settings model loading from environment and root `.env` with secret masking.
- `backend/app/core/db.py`: Lazy SQLAlchemy engine, sessionmaker, and `get_db` generator.
- `backend/app/core/logging.py`: Structlog configuration supporting JSON (prod) and console (dev/test) formatters.
- `backend/app/core/middleware.py`: Request-ID propagation and structured access duration logging.
- `backend/app/modules/platform/schemas.py`: Response schemas for `/health` and `/health/ready`.
- `backend/app/modules/platform/router.py`: Liveness and readiness probe implementations using sync `def`.
- `backend/tests/conftest.py`: Fixtures with cache clearing and dependency override teardown.
- `backend/tests/test_config.py`: Configuration and secret masking test cases.
- `backend/tests/test_health.py`: Live and unreachable database probe test cases.
- `backend/tests/test_request_id.py`: Request-ID generation and validation test cases.
- `backend/README.md`: Backend documentation, layout, commands, and endpoint table.
- `README.md`: Added backend running instructions and updated status to Milestone 2.
- `docs/ARCHITECTURE_DECISIONS.md`: Added ADR-013 (`uv`), ADR-014 (probe routing conventions), and ADR-015 (direct-to-main workflow).
- `docs/PROJECT_STATUS.md`: Marked Milestone 2 complete.
- `docs/PROJECT_CONTEXT.md`: Recorded direct-to-main workflow, package versions, and Milestone 3 next action.
- `docs/LEARNING_NOTES.md`: Added Milestone 2 learning notes (< 45 lines).
- `docs/TODO.md`: Ticked Milestone 2 tasks and added Milestone 3.

### Decisions & Deviations
- Fast-forward merged Milestone 1 to `main`, pushed to `origin/main`, and tagged `m1-docker-postgres`.
- Switched to direct-to-main workflow without milestone feature branches, enforcing pre-push quality gates.
- Resolved Ruff rule B008 by using modern `Annotated[Session, Depends(get_db)]` parameter typing in platform router.
- Configured Ruff per-file-ignores for `tests/*` covering `S101` (assert), `S105` (hardcoded password strings in test data), and `S106`.
- Live failure drill executed with detached uvicorn process and `--max-time 5` curl timeouts; verified 503 during outage and recovery to 200 after container restart. Zero secrets leaked in logs.

---

## 2026-11-26 — Milestone 1: Docker Environment & PostgreSQL Development Database

### Objectives
- Verify Docker daemon and Docker Compose availability on Windows 11 host.
- Author `.env.example` template with placeholder values for PostgreSQL configuration.
- Generate local `.env` with a 36-character cryptographically secure password (alphanumeric).
- Create `compose.yaml` with pinned `postgres:17` image, localhost-only binding (`127.0.0.1:5432`), named volume `kestrel_pgdata`, and `pg_isready` healthcheck.
- Verify container startup, healthy status, `SELECT version()`, volume persistence across `down`/`up` cycles, and complete table cleanup.
- Enforce strict secret hygiene: ensure `.env` remains ignored and real secrets never leak into git.

---

## 2026-11-25 — Milestone 0: Repository Bootstrap and Documentation System

### Objectives
- Initialize empty Git repository with branch safety on `main`.
- Configure robust `.gitignore` and `.gitattributes` to prevent secret leaks and handle cross-platform line endings.
- Establish monorepo skeleton (`backend/`, `frontend/`, `infra/`, `docs/`, `.github/`).
- Author core project documentation (PRD, Architecture, ADRs, Context, Status, Learning Notes, TODO).
- Verify secret exclusion and branch tracking on remote.
