# Production Deployment & Operations Runbook — Kestrel AI Control Center

This runbook documents production-like local container orchestration ([`compose.prod.yaml`](../compose.prod.yaml)), environment secret requirements, database migrations, PostgreSQL backup/restore verification, HTTPS termination, and zero-budget hosting trade-offs. Live cloud deployment awaits explicit user approval; never provision paid cloud resources or commit secrets to the repository.

---

## 1. Architecture Overview (`compose.prod.yaml`)

The production Compose stack runs four cooperating services on an isolated Docker bridge network:

| Service | Source | Role | Exposed Host Port |
|---|---|---|---|
| `postgres` | `postgres:17` | Primary datastore (`kestrel_prod_pgdata` volume) | None (internal network only) |
| `api` | `backend/Dockerfile` | FastAPI API (`uvicorn app.main:app`, `APP_ENV=prod`, OpenAPI/Swagger disabled) | None (reached via Nginx proxy) |
| `worker` | `backend/Dockerfile` | Standalone APScheduler worker (`python -m app.worker`) probing providers & alert rules | None (internal network only) |
| `frontend` | `frontend/Dockerfile` + `infra/nginx/default.conf` | Multi-stage built Vite SPA + Nginx reverse proxy (`/api/`, `/health`, `/health/ready`, SPA fallback) | `127.0.0.1:${FRONTEND_HTTP_PORT:-8080}:80` |

Nginx (`infra/nginx/default.conf`) preserves a strict single-origin architecture (no browser CORS needed), restricts `/api/` request bodies (`client_max_body_size 1m`), sets defense-in-depth headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy` with `script-src 'self'`), and blocks public access to `/metrics` (`return 404`).

---

## 2. Required Production Environment Variables

Supply all required credentials through runtime secrets or an untracked environment file outside git (for example `~/kestrel-prod.env`, never committed to the repository). `compose.prod.yaml` fails fast if required secrets are unset.

| Variable | Required | Purpose & Generation Guidance |
|---|---|---|
| `POSTGRES_USER` | Yes | PostgreSQL role name (e.g., `kestrel_prod`). |
| `POSTGRES_PASSWORD` | Yes | Strong unique PostgreSQL password (`python -c "import secrets; print(secrets.token_urlsafe(32))"`). |
| `POSTGRES_DB` | Yes | Production database name (e.g., `kestrel_prod`). |
| `JWT_SECRET_KEY` | Yes | Minimum 32 chars, must not start with `change_me` (`python -c "import secrets; print(secrets.token_urlsafe(48))"`). |
| `PROVIDER_CREDENTIALS_KEY` | Yes (for worker / provider encryption) | Fernet URL-safe 32-byte base64 key (`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`). |
| `METRICS_AUTH_TOKEN` | Recommended | Bearer token protecting internal `GET /metrics` scraping (`python -c "import secrets; print(secrets.token_urlsafe(32))"`). |
| `REGISTRATION_ENABLED` | Recommended (`false`) | Keep `true` only while bootstrapping the initial admin workspace, then switch to `false`. |
| `DEMO_VIEWER_EMAIL` | Optional | Enables password-less, read-only demo sign-in for this seeded viewer. Leave unset when the deployment holds real data. |
| `COOKIE_SECURE` | Recommended (`true`) | Ensures `kestrel_refresh` cookies require HTTPS when fronted by a TLS reverse proxy (set `false` only for plain `http://127.0.0.1` local smoke testing). |
| `FRONTEND_HTTP_PORT` | Optional (`8080`) | Local loopback host port bound by Nginx (`127.0.0.1:<port>:80`). |

---

## 3. Running the Production-Like Stack Locally

Always keep secrets in a file outside the repository (e.g. `~/kestrel-prod.env` or `$env:USERPROFILE\kestrel-prod.env`) and pass `--env-file <external-path>`:

1. **Validate configuration & build images**:
   ```powershell
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml config --quiet
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml build
   ```
2. **Start PostgreSQL and wait until healthy**:
   ```powershell
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml up -d postgres
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml ps
   ```
3. **Run database migrations (`alembic upgrade head`) before starting app workers**:
   ```powershell
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml run --rm api alembic upgrade head
   ```
4. **Start the API, background worker, and Nginx frontend**:
   ```powershell
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml up -d api worker frontend
   ```
5. **Verify health probes through Nginx**:
   ```powershell
   Invoke-RestMethod http://127.0.0.1:8080/health
   Invoke-RestMethod http://127.0.0.1:8080/health/ready
   ```
6. **Clean shutdown (when finished testing locally)**:
   ```powershell
   docker compose --env-file $env:USERPROFILE\kestrel-prod.env -f compose.prod.yaml down
   ```

---

## 4. Database Backup & Restore Verification

Backups use `pg_dump --format=custom` and write outside the git repository working tree by default (`%LOCALAPPDATA%\kestrel\backups` on Windows, `~/kestrel-backups` on Linux/macOS). Both scripts refuse to write inside the repository directory.

### Creating a Backup

- **Windows PowerShell**:
  ```powershell
  .\scripts\backup_postgres.ps1 -ComposeFile compose.prod.yaml
  ```
- **Linux / macOS / WSL**:
  ```bash
  ./scripts/backup_postgres.sh -f compose.prod.yaml
  ```

### Verifying Archive Integrity & Test Restore

Never restore onto a live production or populated development database before inspecting the archive:

1. Inspect the archive table of contents (adjust container/service if using `compose.prod.yaml`):
   ```powershell
   cmd /c "docker compose -f compose.prod.yaml exec -T postgres pg_restore --list < C:\path\to\kestrel_default_20261218T180000Z.dump"
   ```
   *(On Linux/macOS: `docker compose -f compose.prod.yaml exec -T postgres pg_restore --list < ~/kestrel-backups/kestrel_default_<ts>.dump`)*
2. Restore into a disposable verification database (`kestrel_restore_verify`) and spot-check table row counts:
   ```bash
   docker compose -f compose.prod.yaml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "CREATE DATABASE kestrel_restore_verify"'
   docker compose -f compose.prod.yaml exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d kestrel_restore_verify --no-owner --no-privileges' < ~/kestrel-backups/kestrel_default_<ts>.dump
   docker compose -f compose.prod.yaml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d kestrel_restore_verify -c "SELECT count(*) FROM workspaces; SELECT count(*) FROM usage_events;"'
   docker compose -f compose.prod.yaml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE kestrel_restore_verify"'
   ```

---

## 5. HTTPS / TLS Termination

`infra/nginx/default.conf` serves plain HTTP on port `80` inside the container because external TLS certificates belong at the host/edge layer:

- **Self-hosted VM (recommended with Caddy)**: Point your domain (`A`/`AAAA`) to the server, bind Nginx to `127.0.0.1:8080:80`, and run Caddy with automatic Let's Encrypt certificates:
  ```caddyfile
  kestrel.example.com {
      reverse_proxy 127.0.0.1:8080
  }
  ```
- **Upstream Host Nginx or Managed PaaS TLS**: Ensure TLS terminates at the proxy/load balancer, forward `X-Forwarded-Proto: https`, keep `COOKIE_SECURE=true`, and set `Strict-Transport-Security` at the HTTPS terminator after verifying certificates.

---

## 6. Zero-Budget Free-Hosting Comparison (Decision Pending Approval)

If deploying Kestrel publicly with zero monthly spend, container topology must fit free-tier CPU, memory, sleep, and background-worker constraints. **No live deployment or paid cloud resource is provisioned without explicit author approval.**

| Platform (Free Tier) | What Runs Cleanly | Key Limits & Operational Caveats | Best Fit for Kestrel |
|---|---|---|---|
| **Render** (Free Web Service + Free PostgreSQL) | `frontend` static site / Docker web service + managed Postgres | Free web services spin down after 15 min idle (~30–60s cold start); free Postgres **expires/deletes after 30–90 days** unless upgraded; no always-on background worker (`app.worker`) on free tier. | Short-lived demos only; ephemeral DB limit is risky for persistent telemetry. |
| **Fly.io** (Legacy free / pay-as-you-go trial) | Docker `api`, `worker`, `frontend` microVMs | Modern new accounts generally require a billing card and have usage credits rather than guaranteed permanent free Compute + HA Postgres; unmanaged Postgres consumes significant RAM (~256–512 MB). | Good container portability, but not strictly cardless zero-cost long-term. |
| **Railway** (Free Trial / Limited Tier) | Compose-like multi-service Docker (`api` + `worker` + `frontend` + Postgres) | Trial credit expires after initial window/monthly cap; sustained 24/7 API + worker + Postgres exceeds ongoing free allowance. | Quick short-term prototype validation. |
| **Neon** (Free Managed PostgreSQL) | External PostgreSQL 17 database (`sslmode=require`) | Free compute auto-suspends after inactivity (small wake latency), storage/compute-hour monthly cap; needs `api` + `worker` + `frontend` hosted elsewhere. | Strong zero-cost durable PostgreSQL option paired with an always-on free compute host or local VM. |
| **Supabase** (Free Managed PostgreSQL) | External PostgreSQL database | 500 MB database cap and projects **pause after 7 days of inactivity** on the free tier; overbuilt if you only need raw Postgres for Kestrel. | Viable alternative Postgres DB if kept active daily; Neon is lighter for pure SQLAlchemy usage. |
| **Self-Hosted Oracle Cloud Always Free / Home Linux + Cloudflare Tunnel** | Full `compose.prod.yaml` (`postgres` + `api` + `worker` + `frontend` + Prometheus/Grafana) | Requires maintaining host OS updates or local uptime; Oracle Always Free ARM requires identity verification/availability. | Only truly zero-budget option that keeps PostgreSQL, `uvicorn`, and `app.worker` running continuously 24/7 without cold starts or DB expiry. |

---

## 7. Public Demo on Neon + Vercel (Free Tiers)

A read-only demo on sample data. Do not reuse these steps for real data: the demo workspace is deleted and rebuilt every day, and visitors sign in without a password.

### 7.1 Neon (database)

Create a project with **PostgreSQL 17** in **AWS US West 2 (Oregon)**, next to the API region. From the connection details take the host, user, password and database name of the **direct** (not pooled) connection.

### 7.2 Seed the database from GitHub Actions

In the repository under **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
|---|---|---|
| Secret | `DEMO_POSTGRES_HOST` | Neon host |
| Secret | `DEMO_POSTGRES_USER` | Neon user |
| Secret | `DEMO_POSTGRES_PASSWORD` | Neon password |
| Secret | `DEMO_POSTGRES_DB` | Neon database name |
| Secret | `DEMO_ADMIN_PASSWORD` | A new password of 12+ characters for `demo@example.com` |
| Variable | `DEMO_DEPLOYMENT` | `true` |

Then run **Actions → Demo data → Run workflow**. It applies the migrations and seeds the demo. It runs again every day at 03:17 UTC and when migrations change. GitHub disables scheduled workflows in a public repository after 60 days without activity.

### 7.3 Vercel project for the API

Import the repository with **Root Directory** `backend`. Vercel serves `app.main:app` as a Python function ([`backend/vercel.json`](../backend/vercel.json) keeps it in `pdx1`, next to Neon). Set these environment variables:

| Name | Value |
|---|---|
| `APP_ENV` | `prod` |
| `COOKIE_SECURE` | `true` |
| `REGISTRATION_ENABLED` | `false` |
| `DEMO_VIEWER_EMAIL` | `demo-viewer@example.com` |
| `PGSSLMODE` | `require` |
| `POSTGRES_PORT` | `5432` |
| `POSTGRES_HOST`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Neon values |
| `JWT_SECRET_KEY` | A new random string of 32+ characters |
| `METRICS_AUTH_TOKEN` | Another random string; without it `/metrics` is public |

Check that `https://<your-api>.vercel.app/health/ready` returns 200. Use the project's production domain; per-deployment URLs may require a Vercel login.

[`render.yaml`](../render.yaml) remains as an alternative host for the API. Render asked for a payment card when this demo was set up (December 2026), which is why the steps above use Vercel.

### 7.4 Vercel project for the frontend

1. Add this rewrite **above** the `/(.*)` one in [`frontend/vercel.json`](../frontend/vercel.json), using the exact production domain of your API project. The browser sends passwords and cookies through it, so never guess the name.
   ```json
   { "source": "/api/:path*", "destination": "https://<your-api>.vercel.app/api/:path*" }
   ```
2. Import the repository with **Root Directory** `frontend` (Vite preset).
3. Set the environment variable `VITE_DEMO_LOGIN=true` and leave `VITE_API_BASE_URL` unset.

### 7.5 Limits of this setup

- The API function and the Neon database both start on demand, so a first visit after a quiet spell is slower. The app waits and says so.
- Sign-in limits are counted per function instance, so they are weaker than on a single server.
- There is no background worker: provider probes and alert evaluation do not run on a schedule. The daily re-seed evaluates the sample alerts.
- The API sees the proxy's address, not the visitor's, so the per-address sign-in limits are shared by all visitors.
