# Engineering Case Study — Kestrel AI Control Center

## 1. Problem & Design Constraints

Teams integrating LLMs quickly run into blind spots: token spend drifts without historical rate tracking, latency spikes or upstream rate-limit errors blend into normal traffic, and compliance teams push back when observability proxies log sensitive user prompts in third-party stores.

Kestrel AI Control Center was designed and built under four strict constraints:
1. **Privacy-first by construction**: Never accept, store, or echo user prompts, model completions, or raw credentials anywhere in the database, validation errors, or logs.
2. **Ingest-API-first decoupled telemetry**: Application code emits asynchronous usage metadata (`provider`, `model`, `input_tokens`, `output_tokens`, `latency_ms`, `status`, `error_type`) to `POST /api/v1/ingest/events` via a non-blocking bounded queue instead of routing live LLM inference through a latency-adding proxy.
3. **Single-developer velocity with production rigor**: Modular monolith backend + isolated background worker backed by real PostgreSQL 17, deterministic migrations (`0001`–`0007`), strict TypeScript frontend, and reproducible quality gates.
4. **Zero-budget portability**: Self-contained Docker Compose stacks for local development, monitoring (`prometheus` + `grafana`), and single-origin Nginx production packaging without paid SaaS dependencies.

---

## 2. Key Architecture Decisions

Kestrel documents trade-offs in 38 Architecture Decision Records ([`docs/ARCHITECTURE_DECISIONS.md`](ARCHITECTURE_DECISIONS.md)). Six foundational decisions define the system:

1. **Privacy-First Ingest & Non-Echoing Validation (`ADR-033`, `ADR-034`, `ADR-035`)**
   - `IngestEventItem` enforces `ConfigDict(extra="forbid")` so any accidental `prompt` or `response` field is immediately rejected with HTTP `422`.
   - A global `RequestValidationError` handler strips `"input"`, `"ctx"`, and `"url"` from `422` responses so rejected payloads or short passwords are never echoed back to clients or logs.
   - `kestrel-client` bounds telemetry memory (`queue_size=1000`), drops newest items rather than blocking host applications, reuses `idempotency_key` across retries against `ON CONFLICT DO NOTHING`, and permanently disables telemetry on HTTP `401`.

2. **Ingest-Time Cost Snapshotting & Exact Decimal Contracts (`ADR-042`, `ADR-049`)**
   - Computing historical spend dynamically against mutable rate cards breaks past invoices when provider prices change. Kestrel snapshots `unit_cost_usd` (`Numeric(18, 8)`) onto `usage_events` at ingest using the `model_prices` rule effective at `occurred_at`, with explicit admin backfill (`50,000`-row batch cap) for previously unpriced events.
   - Every monetary field crosses REST and UI boundaries as a normalized 8-decimal string (`^\d+\.\d{8}$`), validated at runtime on the frontend (`parseDecimal8`) and arithmetic-checked via `BigInt` scaled integers to eliminate IEEE-754 float drift.

3. **On-Demand Analytics (`percentile_cont`) Before Rollups (`ADR-044`, `ADR-045`)**
   - Rather than prematurely maintaining a `usage_hourly` materialization pipeline, analytics queries run directly over indexed `usage_events` with bound parameters, UTC bucket boundaries (`[from, to)`), success-only latency percentiles (`percentile_cont`), and `SET LOCAL statement_timeout = '10s'`.
   - Rollup tables remain explicitly deferred behind measured latency budgets (`<= 1,000 ms` 30-day `p95` target).

4. **Defense-in-Depth Auth & Session Lifecycle (`ADR-020`, `ADR-024`, `ADR-026`, `ADR-040`)**
   - Short-lived HS256 JWT access tokens (`15` min) live strictly in browser JavaScript memory (`tokenStore.ts`)—never `localStorage` or `sessionStorage`.
   - Opaque refresh tokens rotate on every `/api/v1/auth/refresh` inside a single `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth` cookie with refresh-token family reuse detection and module-level single-flight + Web Locks (`navigator.locks`) deduplication, guarded by a required `X-Kestrel-Client: web` CSRF header.

5. **Fernet Encrypted Provider Credentials & Separate Worker (`ADR-051`, `ADR-052`)**
   - Upstream provider secrets are encrypted at rest with fail-closed Fernet (`PROVIDER_CREDENTIALS_KEY`), stripped from API/audit responses (`has_api_key: bool`), and probed on-demand or periodically by a decoupled APScheduler process (`python -m app.worker`).
   - Workspace alert evaluation runs pure `Decimal` rules in the same worker cycle against a partial unique index (`WHERE status = 'firing'`) so breaching conditions create a single deduplicated incident and auto-resolve when telemetry recovers.

6. **Low-Cardinality Observability & Single-Origin Edge (`ADR-053`, `infra/nginx/default.conf`)**
   - `KESTREL_REGISTRY` exposes bounded operational counters and histograms (`kestrel_http_requests_total`, `kestrel_http_request_duration_seconds`, `kestrel_ingest_events_total`, `kestrel_provider_health_checks_total`, `kestrel_alerts_evaluated_total`) using normalized FastAPI route templates and collapsing 404 probes to `"unmatched"`, forbidding PII/tenant UUIDs in metric labels.

---

## 3. Security Model Highlights

See [`docs/SECURITY.md`](SECURITY.md) (Sections 1–11) for the full Threat Model & Security Review checklist:
- **Multi-Tenant Isolation**: `WorkspaceScopedRepository` extracts `workspace_id` strictly from validated credentials (never request payloads/headers) and returns `404` on cross-tenant UUID lookups to eliminate existence oracles.
- **Credential Separation**: `kst_*` SHA-256 ingestion keys authenticate only `POST /api/v1/ingest/events`; JWTs authenticate only user/admin routes.
- **XSS & CSP Hygiene**: Untrusted telemetry strings (`provider`, `model`, `app_name`, `error_type`) render strictly as React text, ECharts tooltips use `renderMode: "richText"` without API strings, external pricing `source_url`s validate `http:`/`https:`, and production Nginx enforces `script-src 'self'` with zero inline scripts.

---

## 4. Verified Performance Benchmarks (`docs/PERFORMANCE.md`)

Measured empirically on PostgreSQL 17 (`postgres:17` inside Docker on Windows 11 / WSL2 6 GB RAM) using deterministic datasets in scratch database `kestrel_perf` (`app.cli.measure_analytics`, 3 warmups + 20 HTTP repeats):

| Dataset Tier | Scope | Headline `p95` Latency Results |
|---|---|---|
| **Tier 1 (`120,000` events)** (`70 MB` table, `45 MB` indexes) | Initial 24h / 7d / 30d suite | All 7 analytics/feed endpoints well under `1,000 ms` — slowest 30d was `breakdown_model` at **188.09 ms `p95`** (`usage_feed` top-50 index scan: **16.04 ms `p95`**). |
| **Tier 1 JIT Reconciliation** (`118,521` events, `cost_anomalies`) | Investigating 30d `EXPLAIN` (`1,351.80 ms`) vs HTTP (`179.70 ms`) | Planner cost (`35001633`) triggered 38 PostgreSQL LLVM JIT functions consuming **423–615 ms** warm/cold (`SET LOCAL jit = off` dropped query time to **82.93 ms**). Re-measured JIT-enabled HTTP `p95`: **447.66 ms** (24h), **486.91 ms** (7d), **558.96 ms** (30d). |
| **Tier 2 (`600,000` events)** (`418 MB` table, `291 MB` indexes) | Scaling boundary check | `breakdown_model` 30d reached **1,373.44 ms `p95`** and `cost_anomalies` 7d reached **1,053.01 ms `p95`**, empirically locating ~600k events/workspace as the crossover justifying future `usage_hourly` rollups (`ADR-044`). |

---

## 5. Quality & Verification Summary

- **Backend (`backend/`)**: **266 passed** on live PostgreSQL 17 (including schema migrations `0001`–`0007`, concurrency row-lock tests, cross-tenant `404` tests, pricing arithmetic, alerts lifecycle, Prometheus metrics, and SDK wire-contract verification).
- **Frontend (`frontend/`)**: **82 passed** Vitest unit/component/XSS/axe-accessibility tests + ESLint + Prettier + TypeScript strict build; lazy-loaded route chunks keep initial entry JS compact.
- **End-to-End (`frontend/e2e/`)**: **3 passed** single-worker Chromium Playwright specs covering registration/reload cookie persistence/logout, one-time API key creation/reveal + pricing setup, and multi-page authenticated navigation smoke (`0` console/page/5xx errors).
- **SDK & Real-Provider Examples (`sdk/python/`, `examples/`)**: **20 passed** SDK tests + **6 passed** offline contract tests against real `openai`, `ollama`, and `google-genai` response classes.
- **Security & CI**: 7 GitHub Actions jobs run on every `main` push and pull request (`scripts/secret_scan.py`, Gitleaks commit-history scan, `pip-audit`, plus local `npm audit --audit-level=high` returning **0 vulnerabilities**).
