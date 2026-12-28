# Security Architecture & Policies — Kestrel AI Control Center

## 1. Overview
Kestrel AI Control Center is a multi-tenant observability and operations control center for LLM-powered applications. Because it handles organizational usage metrics, provider credentials, and access controls, security invariants are embedded directly into the software architecture and developer workflow.

---

## 2. Authentication & Credential Architecture

### 2.1 Password Hashing (Argon2id)
- **Algorithm**: Argon2id via `argon2-cffi` using RFC 9106 recommended defaults (memory-hard, resistant to GPU/ASIC cracking).
- **Password Policies**: Minimum 12 characters, maximum 128 characters. No arbitrary composition rules that encourage predictable patterns.
- **Timing Attack Mitigation**: When login fails due to a nonexistent email, `authenticate()` performs a dummy verification against a pre-hashed random value (`get_dummy_hash()`). This equalizes CPU execution time and prevents email enumeration (ADR-023).
- **Rehashing**: The system inspects `password_needs_rehash()` on every successful login and automatically updates hashes if algorithm parameters evolve.

### 2.2 Access Tokens (JWT)
- **Signature Algorithm**: HMAC-SHA256 (`HS256`).
- **Security Constants (ADR-020)**:
  - `JWT_ALGORITHM`: `"HS256"` (hardcoded constant in code; never read from user input or token headers).
  - `JWT_ISSUER`: `"kestrel"`.
  - `JWT_AUDIENCE`: `"kestrel-api"`.
- **Claim Design (ADR-021)**: Access tokens contain only:
  - `sub`: User UUID string
  - `iat`: Issued-at Unix timestamp
  - `exp`: Expiration Unix timestamp (default 15 minutes, configurable 1..60)
  - `iss`: Issuer (`kestrel`)
  - `aud`: Audience (`kestrel-api`)
  - `typ`: Token type (`access`)
- **Claim Minimization**: Role, email, and workspace identifier are **deliberately excluded** from the token payload.

### 2.3 Database-Backed Dynamic Authorization (ADR-021)
All authenticated requests decode the user UUID from `sub` and query PostgreSQL directly:
1. Verifies that the user still exists.
2. Verifies that `is_active` is `true`. Deactivated users are blocked immediately, even with unexpired JWTs.
3. Retrieves current `role` (`admin` vs `viewer`) and `workspace_id` fresh from the database.

### 2.4 Sessions & Refresh Token Rotation (ADR-024, ADR-026)
- **Cryptographic Storage**: Refresh tokens are 288-bit URL-safe random strings generated via `secrets.token_urlsafe(48)`. Only deterministic SHA-256 digests (`token_hash`) are persisted in PostgreSQL; plaintext tokens are never stored.
- **HttpOnly Cookie Delivery**: Refresh tokens are transmitted exclusively via an `HttpOnly`, `Path=/api/v1/auth`, `SameSite=Strict`, `Secure` (auto-enabled in production) cookie (`kestrel_refresh`). JavaScript has no programmatic access to the token.
- **Strict Rotation**: On every `/refresh` call, the presented refresh token is revoked, its `replaced_by_id` pointer is set to the successor token, and a fresh access/refresh pair is issued.
- **Automatic Reuse Detection**: If an already revoked refresh token is presented, Kestrel treats it as active session theft. The entire rotation family (`family_id`) is instantly revoked in a committed transaction, an audit alert is recorded (`auth.refresh_reuse_detected`), and the client receives a generic 401 with a cleared cookie.
- **Cookie Clearance**: Logging out or encountering an expired, invalid, or reused refresh token automatically instructs the browser to delete the cookie (`Max-Age=0`).

---

## 3. Operational & Security Audit Trail (ADR-025, ADR-027)

- **PostgreSQL Audit Log**: Immutable append-only operational history stored in `audit_logs` table with primary key `BIGINT GENERATED ALWAYS AS IDENTITY`, foreign key `ON DELETE RESTRICT` on `workspace_id` to guarantee audit trail permanence, `ON DELETE SET NULL` on `actor_user_id`, and composite index `(workspace_id, created_at DESC)`. Recorded action names and payload schemas are cataloged in [`AUDIT_ACTIONS.md`](AUDIT_ACTIONS.md).
- **Recorded Security Events**:
  - `auth.register`: User and organization account initialization.
  - `auth.login`: User authentication success.
  - `auth.refresh_reuse_detected`: Security alarm triggering token family invalidation.
  - `auth.logout`: Session family revocation and cookie cleanup.
- **Request-ID Correlation**: Automatically binds the active `structlog` request UUID to audit rows (`VARCHAR(64)` supporting full 64-character IDs) for cross-tier log and trace correlation.
- **Omission of Unvalidated IP/User-Agent**: Client IP address and User-Agent headers are deliberately omitted from audit rows pending an explicit reverse-proxy trusted-header derivation design.
- **Defense-in-Depth Sanitization**: Audit recording service validates all `details` payload dictionaries, throwing an exception if any sensitive security keys or substrings (`password`, `token`, `secret`, `cookie`, `authorization`, `hash`) are detected. Details default to `{}` when not provided.
- **Transactional Consistency**: Standard audit events flush within the caller's database transaction, rolling back automatically if the business operation aborts. Security violations (e.g. reuse detection) execute in an explicit committed transaction to ensure immediate revocation.

---

## 4. Multi-Tenant Data Isolation (ADR-022)

Kestrel uses a shared-database, shared-schema multi-tenancy model isolated at the row level via foreign keys to `workspaces(id)`:
- **`WorkspaceScopedRepository`**: All tenant-aware repositories inherit from `app.core.tenancy.WorkspaceScopedRepository`.
- **Automatic Scoping**: Query methods apply `scope(statement, Model)` which binds `Model.workspace_id == self.workspace_id`.
- **Unscoped Exception**: Only initial email login (`get_user_by_email`) and token decoding (`get_user_by_id`) operate unscoped because the requesting workspace is not yet known.
- **Foreign Key Invariant**: Relational models enforce `ON DELETE RESTRICT` on workspace associations for core accounts and audit logs, with cascading session cleanups.

---

## 5. User Management Security Architecture (ADR-030, ADR-031)

### 5.1 Admin Trust Model
- Workspace administrators (`role = 'admin'`) hold full administrative authority over their tenant workspace: provisioning new users (`POST /api/v1/users`), reading user details (`GET /api/v1/users/{user_id}`), modifying roles and active states (`PATCH /api/v1/users/{user_id}`), and resetting user passwords (`PUT /api/v1/users/{user_id}/password`).
- Viewers (`role = 'viewer'`) possess strictly read-only access to monitoring dashboards and cannot access user management endpoints (enforced via `AdminUser` dependency returning HTTP 403 Forbidden).

### 5.2 Deactivation Instead of Deletion (ADR-030)
- User accounts are **never hard-deleted** from PostgreSQL.
- Offboarding is accomplished exclusively by setting `is_active = false`.
- **Audit Preservation**: Soft deactivation ensures historical audit records (`audit_logs.actor_user_id`) remain intact, relational foreign keys remain valid, and forensic attribution is preserved indefinitely.
- **Immediate Rejection**: `get_current_user` evaluates `user.is_active` on every authenticated request, instantly rejecting deactivated users with HTTP 401 Unauthorized regardless of JWT expiration.

### 5.3 Last-Active-Admin Invariant & Concurrency Protection (ADR-030)
- A tenant workspace must never become orphaned without an active administrator.
- `update_user` strictly forbids demoting or deactivating a workspace's sole remaining active admin, returning HTTP 409 Conflict (`Cannot remove the last active admin`).
- **Workspace Row Lock**: To eliminate race conditions where two administrators simultaneously demote or deactivate each other, the operation acquires an exclusive row lock on the workspace (`SELECT id FROM workspaces WHERE id = :workspace_id FOR UPDATE` via `lock_workspace(db, workspace_id)`) before evaluating the count of active administrators.

### 5.4 Multi-Tenant 404 Isolation (ADR-030)
- To prevent cross-tenant user ID enumeration, any request targeting a `user_id` outside the authenticated caller's workspace returns HTTP 404 Not Found, never HTTP 403 Forbidden.
- An administrator cannot discern whether a user ID belongs to another tenant or does not exist at all.

### 5.5 Session Revocation & Password Lifecycle (ADR-031)
- **Session Termination on Lifecycle Events**: Whenever a user is deactivated, has their password reset by an admin, or changes their own password, all active refresh tokens for that user across all session families are immediately revoked (`revoke_all_user_tokens(db, user_id)`).
- **Self-Service Password Change**: `POST /api/v1/auth/change-password` requires verification of `current_password`, clears the caller's refresh token cookie, and records an `auth.password_change` audit event. Submitting an incorrect current password returns HTTP 400 Bad Request, distinguishing input validation errors from missing/invalid JWTs (HTTP 401). Submitting the same password is also rejected with HTTP 400.

---

## 6. API Keys & Telemetry Ingestion Security (ADR-019, ADR-032, ADR-033)

- **Format & Cryptographic Storage**: API keys are generated as `kst_<secrets.token_urlsafe(32)>` (256-bit entropy). Only the unsalted SHA-256 hex digest (`key_hash`) is persisted in `api_keys`. The plaintext key is returned strictly once on creation with `Cache-Control: no-store` and is never logged or retrievable afterward.
- **Prefix Display & Auditability**: Lists and audit logs (`api_key.create`, `api_key.revoke`) display only the 12-character `key_prefix`.
- **Revocation & Quota**: Workspace admins can idempotently revoke keys (`POST /api/v1/api-keys/{key_id}/revoke`). Active keys are capped at 20 per workspace under an exclusive workspace lock; revoked keys do not count toward the limit.
- **`last_used_at` Throttling**: Valid ingestion updates `last_used_at` via conditional SQL at most once per minute inside the request transaction to avoid write amplification on hot ingestion paths.
- **Strict Plane Separation**: API keys (`X-API-Key` header) authenticate **only** `POST /api/v1/ingest/events` and derive the target `workspace_id` from the database key record. JWT user endpoints reject API keys, and the ingest endpoint rejects JWTs. All failed API-key authentications emit safe reason codes only and return an identical `401 Invalid API key`.
- **Client SDK Security & Delivery Model (ADR-035)**: `kestrel-client` emits a single warning (`API key would be sent unencrypted`) if plain `http://` targets a non-localhost host, masks keys in `repr()`/`str()` and logs, never sends or retains prompt text, and cannot guarantee delivery on process crash (`SIGKILL`) or sustained backend outage due to bounded in-memory queueing.

---

## 7. Frontend Security Contract

- **Access Token In-Memory Only (ADR-018)**: Short-lived access tokens (15-minute lifespan) are retained strictly in JavaScript application memory (React state/context). They must **never** be written to `localStorage`, `sessionStorage`, or client-side storage.
- **Cookie Handling**: Browsers manage the `kestrel_refresh` cookie automatically. The client application code cannot and should not attempt to read or modify it.
- **CSRF Defense-in-Depth**: Because refresh cookies use `SameSite=Strict`, cross-site requests are blocked by modern browsers. For defense-in-depth, `/api/v1/auth/refresh` and `/api/v1/auth/logout` require the custom header `X-Kestrel-Client: web`. Cross-origin HTML forms and scripts cannot set custom headers without CORS preflight approval.
- **Refresh Strategy**: The frontend attempts a silent cookie refresh at page load and reactively after HTTP `401` responses via `/api/v1/auth/refresh` with in-tab single-flight deduplication (and cross-tab Web Locks where supported), rather than running proactive background timers at a percentage of token lifetime.
- **Logout Flow**: Calling `/api/v1/auth/logout` drops the in-memory access token, revokes the server-side session family, and receives a cookie deletion instruction.

---

## 8. Input Validation & Mass-Assignment Protection

- **Pydantic Validation & Non-Echoing 422 Errors (ADR-034)**: All request models use Pydantic v2 schemas with `ConfigDict(extra="forbid")`. A global `RequestValidationError` handler returns only `type`, `loc`, and `msg`, omitting `"input"`, `"ctx"`, and `"url"` so rejected prompt text or short passwords are never echoed back.
- **Mass Assignment Defense**: In `RegisterRequest` and user management schemas, attempting to submit unauthorized fields (`role`, `is_active`, `workspace_id`) triggers an immediate HTTP 422 error.
- **Email Normalization**: Emails are stripped and converted to lowercase before database persistence; enforced at the PostgreSQL layer by `CHECK (email = lower(email))`.

---

## 9. Secret Hygiene & Defense-in-Depth

- **Pydantic `SecretStr`**: Sensitive settings (`postgres_password`, `jwt_secret_key`) use `SecretStr`, which masks output in logs, exceptions, and `repr()`.
- **Secret Scanning Quality Gate (ADR-029)**: Every commit and push requires automated regex and literal scans via `python scripts/secret_scan.py` for database passwords, JWT secrets, forbidden `.env*` files, private keys, and provider API key prefixes (`sk-`, `AIza`, `gsk_`). In CI, this is backed up by `gitleaks/gitleaks-action@v3`.
- **Startup Protection**: If `JWT_SECRET_KEY` is missing, shorter than 32 characters, or contains the placeholder `change_me`, the application refuses to start.
- **No-Cache Headers**: Authentication responses set `Cache-Control: no-store` and `Pragma: no-cache` to prevent reverse proxies or browser caches from storing tokens.
- **Frontend Bundle & Browser Storage Hygiene (ADR-039, ADR-040, ADR-041)**:
  - All `VITE_*` environment variables are embedded in public client bundles (`frontend/.env.example`) and must **never** contain API keys, passwords, or secrets.
  - Browser `localStorage` holds only `kestrel.theme` and `kestrel.sidebar` UI preferences inside `try/catch`; access tokens stay exclusively in JavaScript module memory (`tokenStore.ts`), and refresh tokens stay in `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth` cookies.
  - Auth refresh (`POST /api/v1/auth/refresh`) and logout (`POST /api/v1/auth/logout`) require `X-Kestrel-Client: web`, single-flight in-tab promise deduplication, and Web Locks (`navigator.locks`) across tabs where supported; browsers lacking Web Locks fall back to in-tab single-flight (accepted cross-tab limitation; a short server grace window is a possible later improvement).
  - Redirect targets (`?next=`) pass through `safeNextPath` to block open redirects; `queryClient.clear()` runs on login, logout, and session expiry; auth endpoints use `cache: "no-store"`.
  - Theme pre-initialization runs from static `public/theme-init.js` with zero inline scripts and zero third-party CDNs, preparing for strict CSP and edge security headers at the reverse proxy.
- **Dashboard & Untrusted Telemetry XSS Defense (ADR-046, ADR-047)**:
  - All telemetry strings (`app_name`, `provider`, `model`, `error_type`) are treated as untrusted input and rendered strictly as React text children; `dangerouslySetInnerHTML` is forbidden across `frontend/src/features` and `frontend/src/pages`.
  - ECharts tooltip formatters use `renderMode: "richText"` and output only UTC timestamps and numeric counts/latencies (never HTML strings, never API-supplied text).
  - Runtime response validators throw `ApiError` (`kind: "contract"`) with the fixed safe message `"Unexpected response from the server."`, never echoing response body fragments to UI or errors.
- **API Keys & Pricing Setup Security (ADR-048)**:
  - `/api-keys` gates viewer accounts in UI (`"Admin access required"` without firing `/api/v1/api-keys` requests), uses `cache: "no-store"`, keeps newly created `kst_...` secrets strictly in ephemeral React component state (`gcTime: 0` and `mutation.reset()` on dialog close), and never writes API key secrets to `localStorage`, `sessionStorage`, URLs, logs, or React Query cache.
  - `/pricing` validates external `source_url` links strictly (`http:`/`https:`, `<= 2048` chars, no embedded userinfo) and falls back to plain non-clickable text when invalid.

---

## 10. Known Security Gaps & Planned Roadmap

| Area | Current Status | Planned Mitigation | Milestone |
|---|---|---|---|
| **Rate Limiting & Ingest Body Limits** | Known gap; no request body caps, and no rate limits on `/users` or `/ingest/events` | Application rate limits + Nginx `limit_req` and `client_max_body_size` before production | Milestone 15 / Deploy |
| **Untrusted Telemetry Reporting** | Accepted trade-off; token counts, latency, and timestamps are client-reported and can be spoofed by anyone holding an active API key | Documented trust model; isolate keys per app and revoke compromised keys | Milestone 8 |
| **Manual Key Rotation & No Scopes** | Accepted trade-off; rotation requires manually creating a new key and revoking the old one; keys have workspace-wide ingest scope only | Scoped keys / automated rotation hooks may be added post-MVP | Future Milestone |
| **Idempotency Conflict Policy** | Accepted trade-off; first-write-wins (`ON CONFLICT DO NOTHING`) ignores mismatched payloads sharing an existing `idempotency_key` | Client SDK enforces unique UUID keys per logical LLM call | Milestone 8 |
| **Email Disclosure at Creation** | Known trade-off; 409 Conflict reveals registered email existence | User creation is admin-restricted; accepted trade-off for direct provisioning | Milestone 7 |
| **JWT Lifespan after Password Change** | Known trade-off; unexpired JWT (<= 15 min) remains valid until expiry; all refresh tokens revoked immediately | Acceptable for short-lived JWTs (15 min); instant deactivation blocks all requests | Milestone 7 |
| **Forced Password Reset** | Not yet implemented; temporary admin-set passwords have no forced reset flag | Add `must_change_password` boolean on user model requiring immediate reset | Future Milestone |
| **Email Invitations & Verification** | Not yet implemented; direct admin provisioning only | Asynchronous email dispatch with signed, expiring invitation tokens | Future Milestone |
| **Refresh Tokens** | **Resolved** (Milestone 5) | HttpOnly rotating cookies with reuse detection (ADR-024, ADR-026) | Milestone 5 |
| **Session Revocation** | **Resolved** (Milestone 5, 7) | Family invalidation on logout, reuse detection, deactivation, and password change | Milestone 5 / 7 |
| **Audit Logs** | **Resolved** (Milestone 5b, 7) | Canonical `audit_logs` (migration 0003), 64-char request-ID, recursive sanitization | Milestone 5b / 7 |
| **User Management & RBAC** | **Resolved** (Milestone 7) | Admin CRUD, workspace row lock on last admin, 404 tenant isolation (ADR-030/031) | Milestone 7 |
| **API Keys & Ingest Privacy** | **Resolved** (Milestone 8) | `kst_` SHA-256 keys, shown once, `extra="forbid"` rejects prompt/response fields (ADR-032/033) | Milestone 8 |
| **422 Validation Echo** | **Resolved** (Milestone 9a) | Global `RequestValidationError` handler strips `"input"`, `"ctx"`, `"url"` (ADR-034) | Milestone 9a |
| **SDK Delivery Guarantee** | Accepted trade-off; in-memory bounded queue (`queue_size=1000`) drops newest when full and loses buffered events on crash/SIGKILL | Fail-safe design prioritizes host application availability over telemetry durability (ADR-035) | Milestone 9a |
| **Frontend Session Contract (M5 Frontend)** | **Resolved** (Milestone 10b) | Memory-only access token, HttpOnly refresh cookie + `X-Kestrel-Client: web`, single-flight + Web Locks, `safeNextPath`, `queryClient.clear()` on login/logout (ADR-040, ADR-041) | Milestone 10b |
| **Model Pricing & Cost Backfill** | **Resolved** (Milestone 11a) | Workspace-isolated `model_prices`, Admin-only `POST /pricing/{models,backfill}` with audit trail, exact `Decimal` math, `http/https` `source_url` validation, 50k backfill batch cap (ADR-042) | Milestone 11a |
| **Demo Seed CLI Safety Guards** | **Resolved** (Milestone 11a) | Strict `APP_ENV=dev` refusal outside dev, dry-run default without `--confirm`, `KESTREL_DEMO_PASSWORD` >= 12 chars required (no defaults/logs), `demo-` prefixes & scoped `--reset` (ADR-043) | Milestone 11a |
| **Analytics Queries & Query Safety** | **Resolved** (Milestone 11b) | Aggregate-only `/api/v1/analytics/*`, JWT-only (`401` for API keys), bound-parameter SQL, range-capped (`<= 92d` / `<= 14d` hourly), `SET LOCAL statement_timeout = '10s'` (`503`) (ADR-045) | Milestone 11b |
| **Analytics Query Rate Limiting** | Known gap; no per-user throttling on expensive multi-month analytics scans | Add per-user / IP sliding-window rate limits alongside API throttling | Milestone 15 / Future |
| **In-Memory Access Token XSS Window** | Accepted trade-off; in-memory token is readable by script during page lifetime if XSS occurred | Strict `script-src 'self'` CSP at Nginx proxy + zero inline scripts (ADR-039) | Deploy / Nginx |
| **Cross-Tab Logout Sync** | Known gap; signing out in one tab clears cookie immediately, other open tabs discover expiry on next API refresh | BroadcastChannel or storage-event logout notification | Future Milestone |
| **Login Rate Limiting** | **Partly resolved**; failed logins are limited to 5 per address and email and 30 per email in 15 minutes, demo sign-in to 30 per address per minute. Counts are in memory per process, and behind a proxy the address is the proxy's unless forwarded headers are trusted | Shared counter store and trusted-proxy configuration | Deploy |
| **Read-Only Demo Sign-In** | Opt-in (`DEMO_VIEWER_EMAIL`), password-less. Limited to an active `viewer` in a `demo-` workspace; password change is refused for that account | Leave unset on deployments that hold real data | Deploy |
| **Cross-Tab Refresh Race** | Mitigated via Web Locks (`navigator.locks`); fallback browsers without Web Locks retain small race risk | Web Locks active cleanly; short server rotation grace window optional later improvement | Milestone 10b / Future |
| **Password Reset / Change UI** | **Resolved** (Milestone 15) | Self-service `/settings` password change & admin `/users` reset (inputs cleared immediately) | Milestone 15 |
| **Secret Scanning** | **Resolved** (Milestone 6) | In-repo `scripts/secret_scan.py` pre-push gate + Gitleaks action in CI (ADR-029) | Milestone 6 |
| **Dependency Vulnerability Scanning** | **Resolved (Advisory in CI)** (Milestone 6, 17) | `uv export` + `uvx pip-audit` advisory job in GitHub Actions CI + read-only `npm audit --audit-level=high` (`0` vulnerabilities at M17) | Milestone 6 / 17 |
| **Prometheus Metrics & Observability** | **Resolved** (Milestone 16) | Low-cardinality `KESTREL_REGISTRY`, normalized route templates, optional `METRICS_AUTH_TOKEN` bearer gate (ADR-053) | Milestone 16 |
| **Playwright E2E Auth & RBAC Flows** | **Resolved** (Milestone 17) | Single-worker live Playwright suite covering register, reload cookie refresh, logout, one-time key reveal, pricing, and zero console/5xx navigation smoke | Milestone 17 |
| **CORS** | Restrictive default (single origin via Vite `/api` proxy in dev, Nginx in prod) | Same-origin architecture removes cross-origin exposure (ADR-026) | Milestone 10a / 15 |
| **CI Action Pinning** | Planned | Pin third-party GitHub Actions to full immutable commit SHAs | Future Milestone |
| **Automated Dependency Updates** | Planned | Dependabot or Renovate for automated pull requests on vulnerable dependencies | Future Milestone |
| **Self-Service Password Reset via Email**| Not yet implemented | Time-limited signed reset tokens dispatched via email service | Future Milestone |

---

## 11. Threat Model & Security Review Checklist (Milestone 17)

| Threat Domain | Control / Invariant | Verification Status |
|---|---|---|
| **Multi-Tenant Isolation** | `workspace_id` is derived strictly from the validated JWT or `X-API-Key` database record (never client headers/params); `WorkspaceScopedRepository` filters all reads/mutations by tenant and returns `404` for cross-tenant IDs (no cross-tenant existence oracle). | Verified in backend isolation suites (`test_tenancy.py`, `test_api_keys_ingest.py`, `test_providers.py`, `test_alerts.py`). |
| **Auth & Session Hardening** | Passwords hashed with Argon2id; short-lived HS256 JWTs stored strictly in JS memory (`tokenStore.ts`, never `localStorage`); rotating opaque `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth` refresh cookies with family reuse detection; `X-Kestrel-Client: web` CSRF defense header required on `/refresh` and `/logout`. | Verified in backend (`test_auth_api.py`, `test_sessions.py`), Vitest auth suite, and Playwright E2E reload/logout flow. |
| **Secrets & Privacy** | Prompts/responses rejected at ingest (`extra="forbid"`) and stripped from 422 validation echoes (`ADR-034`); `kst_*` ingest keys persisted only as SHA-256 hex digests and shown once (`Cache-Control: no-store`); upstream `provider_connections` API keys encrypted at rest with Fernet (`PROVIDER_CREDENTIALS_KEY`, fail-closed) and masked to `has_api_key: bool`; frontend key/password dialogs clear inputs on close/submit. | Verified in `test_ingest_api.py`, `test_providers.py`, `secret_scan.py`, Gitleaks, Vitest & Playwright `/api-keys` flow. |
| **Observability Hygiene** | Unversioned `GET /metrics` exposes strictly bounded operational counters/histograms (`KESTREL_REGISTRY`) using recursive normalized FastAPI route templates and unmatched URL collapse (`"unmatched"`), forbidding PII, tenant UUIDs, secrets, and prompt text; optional constant-time `METRICS_AUTH_TOKEN` bearer gate protects production scraping. | Verified in `test_metrics.py` (`401`/`403`/`200` + PII/UUID absence checks). |
| **Dependency & Supply-Chain Audit** | Read-only `npm audit --audit-level=high` (`frontend/`), `pip-audit` (CI advisory), `scripts/secret_scan.py`, and local Gitleaks run against workspace history. | Checked at M17 (`npm audit --audit-level=high`: `0` vulnerabilities). |
