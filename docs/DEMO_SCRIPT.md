# 3–5 Minute Portfolio Demo Walkthrough — Kestrel AI Control Center

This script provides a crisp, repeatable live demo covering Kestrel's privacy-first telemetry pipeline, cost accounting, alerting, admin controls, and production packaging.

---

## Before Recording (1-Minute Setup)

1. Start PostgreSQL (`docker compose up -d postgres`) and ensure migrations are applied (`cd backend && uv run alembic upgrade head`).
2. *(Optional for rich historical analytics visuals)* Seed deterministic demo data into a demo workspace on dev (`cd backend && uv run python -m app.cli.seed_demo --confirm`) or use an existing workspace created via `/register`.
3. Launch the API (`uvicorn app.main:app --host 127.0.0.1 --port 8000`) and Vite UI (`npm run dev`), then open `http://127.0.0.1:5173`.
4. *(Security reminder)* Keep dev `.env` files closed off-screen and revoke any temporary demo API keys before sharing recordings if live secrets were ever displayed.

---

## Walkthrough Flow (~4 Minutes)

### 1. Hook & Auth Hygiene (`0:00 – 0:45`)
- **Action**: Open `/register` (or `/login`) and sign in to land on `/dashboard`. Reload the browser once (`F5`) and toggle Light/Dark mode in the topbar.
- **Talking Points**:
  - Kestrel is an ingest-API-first LLM observability control center that **never stores user prompts or completions**.
  - Notice session persistence across reload without touching `localStorage`: JWTs stay strictly in JS memory, while an `HttpOnly`, `SameSite=Strict` refresh cookie rotates transparently with single-flight deduplication and a CSRF header (`X-Kestrel-Client: web`).

### 2. Dashboard, Costs & Latency Analytics (`0:45 – 2:00`)
- **Action**: Walk `/dashboard` (switch range `24h` -> `7d` -> `30d`), click **Usage** (`/usage`, filter by status/provider), **Costs** (`/costs`), and **Performance** (`/performance`). Expand one chart's **Show data table** fallback.
- **Talking Points**:
  - Monetary figures use exact 8-decimal `Decimal` arithmetic snapshotted at ingest time and verified end-to-end as strings (`^\d+\.\d{8}$`), flagging partial cost coverage cleanly whenever unpriced models exist.
  - Latency cards report `p50`/`p95`/`p99` exclusively over successful calls (`percentile_cont` directly on PostgreSQL, empirically benchmarked under ~190 ms at 120k events), and every ECharts visualization pairs with an accessible keyboard data table and XSS-safe tooltips.

### 3. Self-Service API Keys, Pricing & Live Python SDK (`2:00 – 2:55`)
- **Action**: Open **API Keys** (`/api-keys`), create a key to show the **one-time reveal modal**, dismiss it (pointing out the plaintext disappears forever and only the prefix + SHA-256 hash remain), then show **Pricing** (`/pricing`) + backfill trigger.
- **Talking Points**:
  - Ingestion (`POST /api/v1/ingest/events`) uses `X-API-Key` isolation (`extra="forbid"` rejects accidental prompt fields, idempotency keys deduplicate retries), paired with our non-blocking `kestrel-client` Python SDK (`examples/` supports OpenAI-compatible/Groq, Ollama, and Gemini).

### 4. Providers, Worker Alerts & Governance (`2:55 – 3:45`)
- **Action**: Open **Providers** (`/providers`) to trigger an on-demand health probe, then open **Alerts** (`/alerts`) and point out the topbar notification bell. Briefly visit **Audit Log** (`/audit`) and **Users** (`/users`).
- **Talking Points**:
  - Upstream provider keys are encrypted at rest with Fernet (`PROVIDER_CREDENTIALS_KEY`) and monitored by a decoupled APScheduler `app.worker` process that also evaluates workspace alert rules against a partial-unique firing index to avoid duplicate incident pages.

### 5. Observability, Testing & Production Close (`3:45 – 4:15`)
- **Action**: Optionally flash the Grafana dashboard screenshot/tab (`infra/monitoring/`) or terminal summary showing all CI checks (`253` backend + `80` Vitest + `3` Playwright E2E + `20` SDK + `6` examples + Gitleaks).
- **Talking Points**:
  - Production deployment runs cleanly via `compose.prod.yaml` behind a single-origin Nginx proxy (`infra/nginx/default.conf`) with multi-stage non-root containers, custom-format backup scripts, and Prometheus `/metrics` with strict low-cardinality route labels.

---

## After Recording Cleanup
- Stop dev/worker servers if temporary, confirm ports `8000` and `5173` are closed, and drop any scratch demo data if created (`seed_demo --reset --confirm` only removes `demo-*` workspaces).
