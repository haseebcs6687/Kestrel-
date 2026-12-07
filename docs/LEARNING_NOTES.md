# Engineering Learning Notes

## Standard Note Format
Each entry follows: Concept | Definition | Why it matters | How we used it | Architecture | Important terminology | Example | Interview questions (3-5) | Practical mistakes | Revision summary.

---

## Learning Notes — Milestone 12b: Setup Security, BigInt Money Validation & PostgreSQL JIT

- **Ephemeral Secret Reveal (`gcTime: 0` + `reset()`)**: Holding newly created `kst_...` secrets strictly in React component state (never storage/URL/logs) and clearing TanStack Query's mutation cache immediately on close (`gcTime: 0`, `mutation.reset()`) closes post-reveal memory leaks.
- **Role Gating Without Probes**: Hiding admin-only routes in sidebar nav and short-circuiting `/api-keys` before `useQuery` (`enabled: isAdmin`) avoids unauthorized 403 churn from non-admin browsers.
- **BigInt Form Money Validation & URL Safety**: Validating `0..100000` USD/1M rates (`<= 8` decimals) using integer `BigInt` scaling rejects binary float/exponent drift (`1e-5`), while `URL` scheme + no-userinfo checks prevent `javascript:` links on user-supplied pricing sources.
- **Planner Cost & LLVM JIT**: PostgreSQL triggers LLVM JIT compilation when estimated cost clears `jit_above_cost` (`100000`); inflated `generate_series` join estimates (`35M`) turned an `83 ms` scan into a `500–906 ms` query.
- **Interview Questions**:
  1. *Q: Why set `gcTime: 0` and call `mutation.reset()` after displaying a one-time API key?* A: React Query retains mutation `data` in memory until garbage collected; resetting on close guarantees plaintext credentials cannot linger in cache or dev tools.
  2. *Q: Why avoid `parseFloat` or `<input type="number">` for 8-decimal USD rates?* A: Binary floats misrepresent decimals and accept exponents; string + `BigInt` integer scaling validates exact `NUMERIC(18, 8)` precision client-side.
  3. *Q: Why skip network calls on `/api-keys` for viewers in React instead of relying solely on server `403`?* A: Server enforcement prevents unauthorized data access, while frontend gating prevents noisy `403` probes and protects non-admin users from dead actions.
  4. *Q: Why can `EXPLAIN ANALYZE` be 6x slower than raw scan time on small analytical tables?* A: Inflated CTE/SRF cost estimates trigger PostgreSQL LLVM JIT compilation overhead (~420–615 ms) that dominates fast in-memory sequential scans.

---

## Learning Notes — Milestone 12a: Dashboard Data Layer, Runtime Contracts, Chart Safety & Code Splitting

- **Server State vs UI State**: UI filter state (`?range=` via `useSearchParams`, Recent tab filter) lives synchronously in URL/component state, while remote telemetry caches stay in TanStack Query (`staleTime: 30_000`, `refetchInterval: 60_000`, `refetchIntervalInBackground: false`, `refetchOnWindowFocus: true`).
- **Timestamp-Free Query Keys**: Keying queries by `["analytics", endpoint, range]` instead of `from`/`to` avoids orphan cache entries on every tick; computing `[from, to)` floored to the UTC minute inside `queryFn` keeps refreshes fresh.
- **Runtime Validation vs TypeScript Types**: `tsc` erases types at runtime; hand-written guards (`^\d+\.\d{8}$` money strings, non-negative ints, valid literals) catch schema drift early and raise `ApiError` (`kind: "contract"`, `"Unexpected response from the server."`) with zero payload echo.
- **Telemetry Strings & Accessible Charts**: Untrusted `app_name`/`provider`/`model`/`error_type` render only as React text children (`chartOptions.ts` uses pure builders with `renderMode: "richText"` and numbers/timestamps only). Charts combine `role="img"`, distinct line styles alongside indigo shades, and `<details>` table fallbacks.
- **Neutral vs Evaluative Deltas & Coverage Comparisons**: Volume metrics (`requests`, `tokens`) use `neutral` polarity; cost, error rate, and latency use `lower_is_better`. Cost deltas return `"Not comparable"` (`price coverage changed`) when period coverage differs by `> 10 pp` or is `null`.
- **Code Splitting**: Loading Sparklines and ECharts views via `React.lazy` + `Suspense` moves `echarts` into an async chunk absent from `dist/index.html` preloads so `/login` and `/register` download no charting code.
- **Interview Questions**:
  1. *Q: Why keep `from`/`to` timestamps out of TanStack Query keys when polling every 60 seconds?* A: Timestamps change every minute; keeping them in keys strands old cache slots and breaks `invalidateQueries`/`refetch`, whereas computing bounds inside `queryFn` reuses one cache slot per range.
  2. *Q: Why pair TypeScript interfaces with runtime contract validators on API responses?* A: TypeScript checks compile-time shapes only; runtime validators prevent malformed server responses (like float money `"12.5"` or NaNs) from corrupting UI formatting silently.
  3. *Q: Why avoid HTML-string tooltip formatters in ECharts on observability dashboards?* A: Interpolating untrusted `model` or `app_name` values into HTML tooltip templates creates DOM-XSS sinks; rendering timestamps/numbers via `richText` and JSX text eliminates HTML injection.
  4. *Q: Why block cost period comparisons when price coverage shifts by more than 10 percentage points?* A: Comparing spend across periods with different priced-request coverage mixes real usage changes with missing rate rules, misleading operators.

---

## Learning Notes — Milestone 11b: On-Demand Analytics, Percentiles, EXPLAIN ANALYZE & Query Safety

- **Concepts Covered**: Percentiles vs averages (ADR-011), continuous interpolation (`percentile_cont`), zero-filling via `generate_series`, UTC calendar alignment across session timezones, success-only latency filters, `EXPLAIN (ANALYZE, BUFFERS)`, indexes vs rollup tables, measuring before optimizing, and bound SQL parameters + `SET LOCAL statement_timeout`.
- **Architecture & Decisions**:
  - *Continuous Percentiles vs Averages*: Averages can never recover tail behavior, and percentiles cannot be averaged across time buckets (`UsageEvent` raw rows remain necessary alongside `percentile_cont` within group). Latency statistics filter `status = 'success'` so fast-failing errors never deflate tail latency.
  - *UTC Bucketing & Zero-Fill*: Converting `TIMESTAMPTZ` to UTC (`AT TIME ZONE 'UTC'`) before `date_trunc` + `generate_series` keeps bucket boundaries identical even when DB session `TIME ZONE` is `'Asia/Karachi'`, while `LEFT JOIN` zero-fills quiet hours/days.
  - *EXPLAIN, Indexes vs Rollups & Measurement*: `EXPLAIN (ANALYZE, BUFFERS)` exposes actual planner node types, external disk sorts, JIT time, and heap buffer hits (`Seq Scan` wins on high-selectivity single-tenant 30d scans, while `ix_usage_events_workspace_id_occurred_at` serves top-50 feeds in `< 1 ms`). Empirical `kestrel_perf` testing proved raw scans easily beat targets without adding `usage_hourly` write amplification.
  - *Query Safety*: Strict parameter binding (`sqlalchemy.text` placeholders + whitelisted identifiers only) blocks SQLi payloads cleanly, while `set_config('statement_timeout', '10s', true)` caps runaway scans (HTTP `503`).
- **Interview Questions**:
  1. *Q: Why can't you compute hourly workspace `p95` across a week by averaging daily `p95` values?* A: Quantiles are non-linear order statistics; averaging bucket quantiles loses weight distribution and ignores sample skew.
  2. *Q: How does `percentile_cont(0.95)` differ from `percentile_disc(0.95)`?* A: `percentile_cont` linearly interpolates between adjacent ordered values (`[400, 500]` -> `480.0`), whereas `percentile_disc` snaps to an existing sample.
  3. *Q: Why did PostgreSQL choose `Seq Scan` instead of an index for a 30-day workspace aggregate?* A: When 97% of heap pages match the predicate, sequential reading beats random index-to-heap lookups.
  4. *Q: Why measure real workloads before adding summary rollup tables?* A: Premature rollups double write paths, complicate idempotent/backfill consistency, and often aren't needed if on-demand queries already meet latency budgets.
- **Revision Summary**: M11b ships all 5 analytics endpoints with empirical PostgreSQL verification and measured scaling baselines.

---

## Learning Notes — Milestone 11a: Exact Pricing Arithmetic, Snapshots, SQL Backfill & Seed Guards

- **Concepts Covered**: `Decimal` vs binary `float` monetary math, `NUMERIC(18, 8)` half-up parity between Python and PostgreSQL, immutable telemetry cost snapshots, atomic `LATERAL` SQL backfill with batch caps, `psycopg3` multi-row `.returning()` counts vs `rowcount == -1`, and fail-closed dev seed CLIs.
- **Architecture & Decisions**:
  - *No Floats in Money (ADR-042)*: Binary floats distort fractional USD rates (`0.1 + 0.2`). Computing in `decimal.Decimal` (`ROUND_HALF_UP` to `1e-8`) paired with PostgreSQL `ROUND(numeric, 8)` guarantees zero Python-vs-SQL drift across 200+ random rates, serialized in JSON solely as plain 8-decimal strings.
  - *Immutable Snapshots*: Copying matching `model_prices` rates onto `usage_events` at ingest (`cost_basis='list_price'`) protects historical spend reports when future rates change; `POST /pricing/backfill` only touches `cost_basis='none'` rows matched against `(occurred_at AT TIME ZONE 'UTC')::date` (`50,000` cap + `more_available`).
  - *Driver Rowcount Gotcha & Seed Safety (ADR-043)*: SQLAlchemy multi-row `INSERT ... ON CONFLICT DO NOTHING` yields `rowcount == -1` on `psycopg3`; `.returning(id)` gives exact inserted counts. `seed_demo` refuses non-`dev` envs, requires `--confirm` + 12+ char `KESTREL_DEMO_PASSWORD`, and limits `--reset` strictly to `demo-` slugs.
- **Interview Questions**:
  1. *Q: Why compare `effective_from` to `occurred_at`'s UTC calendar date instead of local server time?* A: Server timezone varies by host; normalizing both ingest and SQL backfill (`AT TIME ZONE 'UTC'`) guarantees identical rule selection across regions.
  2. *Q: Why cap backfill at 50,000 matched rows per call?* A: Bounds lock duration and transaction memory while reporting `more_available` so admins can safely page large backlogs.
- **Revision Summary**: M11a delivers exact, auditable pricing & backfill plus a guard-railed deterministic demo generator.

---

## Learning Notes — Milestone 10b: Browser Auth, Single-Flight Refresh & Open-Redirect Defense

- **Concepts Covered**: Token storage trade-offs (memory vs `localStorage` vs `HttpOnly` cookies; XSS vs CSRF), single-flight refresh & reuse detection under concurrency / `React.StrictMode` / multiple tabs, Web Locks API (`navigator.locks`), open-redirect defense (`safeNextPath`), identity-boundary query cache clearing (`queryClient.clear()`), and accessible form validation + error focus management.
- **Architecture & Decisions**:
  - *Memory + HttpOnly Cookie (ADR-040)*: Access JWT stays strictly in closure memory (never persisted -> immune to storage dumps; CSP limits XSS window), while `kestrel_refresh` stays `HttpOnly; SameSite=Strict` paired with custom header `X-Kestrel-Client: web` against CSRF.
  - *Single-Flight & Web Locks*: Backend rotation revokes the entire token family if the same cookie rotates twice. Sharing one module-level `inflightRefresh` promise prevents concurrent 401s (or `React.StrictMode` double-mounts via shared bootstrap promise) from colliding; `navigator.locks` coordinates refreshes across browser tabs cleanly.
  - *Guards, Cache & Form A11y (ADR-041)*: `safeNextPath` validates decoded redirect paths (`/` without `//`, `\`, `://`, control chars), `queryClient.clear()` wipes cached tenant data on login/logout, and forms preserve user email, wipe passwords on failure, and move focus to `role="alert"` (`tabIndex={-1}`).
- **Interview Questions & Answers**:
  1. *Q: Why store the access token in module memory and keep the refresh token in an `HttpOnly` cookie?*
     A: `localStorage` leaks tokens to any injected script; `HttpOnly` keeps the long-lived refresh credential unreadable to JS while `SameSite=Strict` + custom header `X-Kestrel-Client` block cross-site CSRF.
  2. *Q: Why would five simultaneous 401 responses without single-flight coordination break the user's session?*
     A: Request #1 rotates cookie C1 -> C2, while #2 sends C1 again; backend reuse detection assumes token theft and revokes the entire session family.
  3. *Q: How does `navigator.locks` help when two tabs refresh at the same time?*
     A: It serializes `/auth/refresh` across tabs in the same origin so the second tab awaits completion cleanly rather than racing on a stale cookie.
  4. *Q: Why clear the React Query cache on login and logout instead of letting keys expire?*
     A: Stale cached responses from a previous user or workspace could briefly render before new queries resolve; clearing synchronously prevents cross-tenant UI leaks.
- **Revision Summary**: Milestone 10b secures SPA authentication end-to-end with zero-persistence JWTs, concurrency-safe refresh, open-redirect guards, and verified accessibility.

---

## Learning Notes — Milestone 10a: Frontend Foundation, Design System & Evidence Discipline

- **Concepts Covered**: Design tokens (`tokens.css` CSS vars), shadcn/ui copy-in component model, SPA + single-origin `/api` proxy (ADR-026), automated WCAG AA contrast & hex-scan tests, accessible charts (`role="img"`, axes, status palette discipline), `localStorage` exception safety, external `theme-init.js` CSP compatibility (ADR-039), and raw evidence integrity in engineering reports.
- **Architecture & Key Decisions**:
  - *Design Tokens & WCAG Tests*: Centralizing colors in `tokens.css` enables instant light/dark switching via `html.dark` and lets unit tests mathematically verify contrast ratios (`>= 4.5:1` text, `>= 3.0:1` focus rings) and forbid hardcoded hex values in components/charts.
  - *Copy-In UI & Single Origin*: `shadcn/ui` generates owned TypeScript/Tailwind components inside `src/components/ui/` rather than opaque third-party packages; Vite proxies `/api` to FastAPI `:8000` so dev mirrors Nginx single-origin cookie semantics without CORS.
  - *CSP-Safe Theme & Accessible Charts*: `public/theme-init.js` executes before React mounts without inline `<script>`, and `localStorage` writes wrap in `try/catch`. ECharts uses tree-shaken imports, runtime CSS var themes (`useChartTheme`), `role="img"` + `aria-label`, and semantic green/red exclusively for status/delta polarity.
  - *Evidence Integrity*: Always capture raw CLI/test outputs to files before citing hashes or test IDs in reports to prevent memory-driven transcription errors.
- **Interview Questions & Answers**:
  1. *Q: Why avoid storing hex colors in chart components when CSS variables exist?*
     A: Hardcoded hex breaks dark-mode transitions cleanly; reading `getComputedStyle(document.documentElement)` keeps ECharts synchronized with active theme tokens.
  2. *Q: Why prefer an external `public/theme-init.js` over an inline `<script>` in `index.html` to prevent theme flash?*
     A: Inline scripts force `'unsafe-inline'` or per-build script hashes under strict CSP (`script-src 'self'`), weakening XSS protection.
  3. *Q: What advantage does shadcn/ui's copy-in model provide over component libraries?*
     A: Teams own the exact DOM, styling, and `aria-*` semantics directly in-repo with zero black-box styling overrides.
  4. *Q: Why must KPI deltas specify polarity (`higher_is_better` vs `lower_is_better`) rather than just positive/negative sign?*
     A: Latency dropping (`-14%`) is healthy (green) while spend rising (`+10%`) is harmful (red); polarity prevents misleading color cues and ensures `sr-only` text conveys quality.
- **Revision Summary**: Milestone 10a builds Kestrel's strict TypeScript SPA foundation with WCAG-tested tokens, accessible ECharts, dev-only design catalog, and full CI checks.

---

## Learning Notes — Milestone 9a: Fail-Safe Telemetry SDK & Contract Testing

- **Concepts Covered**: SDK design, fail-safe non-blocking telemetry, bounded queues & background threads, retry with backoff/jitter & idempotency keys, privacy-preserving estimation, contract tests, and non-echoing 422 handlers.
- **Definitions & Architecture**:
  - *SDK & Fail-Safe Telemetry (ADR-035)*: Client libraries wrap raw HTTP APIs with ergonomic helpers (`track()`, `from_env()`). Telemetry failures, slow networks, or revoked keys must NEVER raise into or slow down the host application.
  - *Non-Blocking Queues & Retries*: `put_nowait()` into a bounded queue drops newest when saturated; a daemon worker retries transient errors (5xx/429/network) with exponential backoff + jitter reusing the event's UUID `idempotency_key` so retries never double-count.
  - *Privacy & Non-Echoing 422 Errors (ADR-034)*: Prompt/completion strings are converted immediately into local `len//4` counts and discarded. FastAPI's default 422 body echoes `"input"` (leaking rejected prompts/passwords); stripping `"input"`, `"ctx"`, and `"url"` preserves debugging (`loc`, `msg`) without echoing secrets.
  - *Monorepo Contract Tests (ADR-036)*: Installing `sdk/python` as a local editable path dependency of `backend` tests real SDK payloads against the real FastAPI + PostgreSQL backend on every commit, catching schema drift instantly.
- **Interview Questions & Answers**:
  1. *Q: Why must an observability SDK use a bounded queue that drops events instead of retrying synchronously on the caller's thread?*
     A: Synchronous retries or unbounded queues turn a telemetry outage into host application latency spikes, thread exhaustion, or OOM crashes. Host app availability always outranks telemetry completeness.
  2. *Q: How do retries and idempotency keys work together safely?*
     A: Generating one `idempotency_key` per event at enqueue time and reusing it across retries lets the server's `ON CONFLICT DO NOTHING` deduplicate timed-out requests that actually succeeded server-side.
  3. *Q: Why did we override FastAPI's default 422 handler to strip `input` and `ctx`?*
     A: Pydantic echoes offending field values under `"input"`. If a client mistakenly sends a prompt or short password, echoing it leaks sensitive data in HTTP responses and downstream access logs.
  4. *Q: What value does a path-dependency contract test provide over unit tests using `MockTransport`?*
     A: `MockTransport` tests against the SDK author's assumptions; running the real SDK against the real backend validates serialization, headers, status codes, and field names end-to-end.
- **Revision Summary**: Milestone 9a delivers `kestrel-client` with bounded non-blocking dispatch, strict privacy isolation, non-echoing 422 validation, and automated contract verification.

---

## Learning Notes — Milestone 8: API Keys, Idempotency & Telemetry Ingestion

- **Concepts Covered**: API key hashing vs encryption, shown-once prefixes, `ON CONFLICT DO NOTHING` idempotency, partial unique indexes, strict untrusted input validation (`extra="forbid"`), credential-derived tenancy, and PostgreSQL transaction `now()`.
- **Definitions & Architecture**:
  - *Hash vs Encrypt (ADR-019, ADR-032)*: API keys are high-entropy (`256-bit`) machine tokens stored as fast unsalted SHA-256 hashes (not reversible encryption, preventing DB snapshot abuse). The full `kst_` key is shown once at creation; lists expose only `key_prefix` (12 chars).
  - *Partial Unique Indexes & `ON CONFLICT`*: `UNIQUE (workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL` enforces idempotency only when keys exist while allowing unlimited NULL-key events. `INSERT ... ON CONFLICT DO NOTHING ... RETURNING id` prevents duplicate races atomically (`201 created` vs `200 duplicate`).
  - *Untrusted Input & Tenancy*: `extra="forbid"` rejects leaked prompts (`422`); bounds reject skewed clocks or negative tokens. Telemetry counts are client-reported and untrusted. `workspace_id` is derived strictly from `X-API-Key`, never the body.
  - *Transaction Start `now()`*: PostgreSQL `now()` evaluates at transaction start, causing rows in one transaction to share `created_at`; tie-breaking by `id DESC` preserves deterministic order.
- **Interview Questions & Answers**:
  1. *Q: Why hash API keys with SHA-256 instead of Argon2 or Fernet encryption?*
     A: 256-bit random keys cannot be dictionary-attacked, so SHA-256 provides sub-millisecond verification without Argon2 CPU spikes on hot ingest paths, while irreversible hashing stops attackers from extracting usable keys from DB backups (unlike symmetric encryption).
  2. *Q: How does a partial unique index enable safe optional idempotency keys?*
     A: Adding `WHERE idempotency_key IS NOT NULL` restricts uniqueness checks to keyed requests, allowing multiple unkeyed (`NULL`) events without collision while backing atomic `ON CONFLICT DO NOTHING` deduplication.
  3. *Q: Why should `workspace_id` be derived from the API key rather than trusted in the request body?*
     A: Trusting body tenant IDs allows any key holder to inject spoofed telemetry into other tenants (IDOR). Binding keys to workspaces server-side enforces strict isolation.
  4. *Q: Why is a tie-breaker column like `id DESC` needed when sorting by `created_at DESC` in PostgreSQL?*
     A: `now()` returns the transaction start timestamp; multiple rows inserted in one transaction share identical `created_at`, making secondary ordering on monotonic `id` essential for deterministic pagination.
- **Revision Summary**: Milestone 8 establishes secure `kst_` API keys and idempotent, privacy-enforcing LLM telemetry ingestion.

---

## Learning Notes — Milestone 7: User Management, Concurrency Protection & Password Lifecycle

- **Concepts Covered**: Race conditions, pessimistic row locks (`FOR UPDATE`), last-admin invariant, soft vs hard delete, multi-tenant 404 vs 403 isolation, session revocation, 400 vs 401 credential error semantics, and admin trust model.
- **Definitions & Architecture**:
  - *Last-Admin Invariant & Row Locks (ADR-030)*: Two concurrent admins demoting each other could both read count=2 and succeed, leaving 0 admins. Enforcing `SELECT ... FROM workspaces WHERE id = :id FOR UPDATE` serializes admin updates per tenant in PostgreSQL, guaranteeing atomic invariant evaluation.
  - *Soft Deactivation vs Hard Deletion*: Deactivating (`is_active = false`) preserves relational foreign keys and immutable audit records (`actor_user_id`), whereas hard deletion destroys forensics. `get_current_user` rejects deactivated users instantly on next request.
  - *Cross-Tenant 404 Isolation*: Requesting another tenant's `user_id` returns 404 Not Found rather than 403 Forbidden to prevent cross-tenant user ID enumeration.
  - *Session Revocation (ADR-031)*: User deactivation, admin password resets, and self-service password changes execute `revoke_all_user_tokens(db, user_id)`, invalidating all active refresh token families to terminate stolen sessions.
  - *HTTP 400 vs 401 on Password Change*: Wrong `current_password` returns 400 Bad Request, not 401 Unauthorized; 401 indicates invalid/missing bearer JWT which triggers client-side logout interceptors, while 400 indicates an invalid payload.
- **Terminology**: Row lock (`FOR UPDATE`), Last-admin invariant, Soft delete, Multi-tenant enumeration, Session revocation, Credential payload error.
- **Interview Questions & Answers**:
  1. *Q: How do you prevent a race condition where two administrators demote each other simultaneously, leaving a tenant without an admin?*
     A: Acquire a pessimistic row lock on the parent workspace (`SELECT id FROM workspaces WHERE id = :id FOR UPDATE`) inside the transaction before counting active admins. The second transaction blocks until the first commits, reading the updated count (=1) and rejecting the demotion with 409 Conflict.
  2. *Q: Why should user accounts in multi-tenant SaaS platforms be soft-deactivated instead of hard-deleted?*
     A: Hard-deleting users deletes or orphans historical audit logs, breaks foreign key integrity, and destroys forensic auditability. Setting `is_active=false` immediately revokes access while keeping historical records intact.
  3. *Q: Why return 404 Not Found instead of 403 Forbidden when an admin requests a user ID belonging to another workspace?*
     A: Returning 403 confirms the targeted user ID exists in the system (cross-tenant enumeration attack). Returning 404 treats resources outside the caller's tenant boundary as nonexistent, preserving total tenant isolation.
  4. *Q: Why should an endpoint validating a "current password" return HTTP 400 instead of HTTP 401 when the password is incorrect?*
     A: HTTP 401 signifies that the caller's authorization header (JWT) is missing or invalid, prompting automated client interceptors to log the user out. An incorrect current password is a failed payload validation, requiring HTTP 400.
- **Practical Mistakes**: Verifying admin counts without row locks, allowing TOCTOU race conditions; returning 403 on foreign tenant resources; failing to revoke refresh tokens on password change; returning 401 on incorrect current password.
- **Revision Summary**: Milestone 7 delivers production-grade user management with concurrency-safe invariants, strict tenant isolation, and session revocation.

---

## Learning Notes — Milestone 6: GitHub Actions CI for Backend

- **Concepts Covered**: Service containers in CI, deterministic lockfile installations, dynamic runner secret masking (`::add-mask::`), dual-layer secret scanning, and advisory dependency vulnerability auditing.
- **Definitions & Architecture**:
  - *PostgreSQL Service Container (ADR-003, ADR-028)*: Ubuntu runner hosts an isolated `postgres:17` container mapped to `127.0.0.1:5432` with healthcheck (`pg_isready`), ensuring tests run against production-identical PostgreSQL engine without mocks.
  - *Dynamic Secret Masking*: Generating ephemeral credentials (`JWT_SECRET_KEY`) at runtime and invoking `echo "::add-mask::$KEY"`; GitHub Actions redaction engine masks every occurrence across step logs and tracebacks.
  - *Dual-Layer Secret Scanning (ADR-029)*: In-repo stdlib scanner (`scripts/secret_scan.py`) acts as local pre-push gate and CI first line; `gitleaks-action@v3` scans full git history (`fetch-depth: 0`) for comprehensive signature coverage.
  - *Advisory Dependency Audits*: Running `pip-audit` with `continue-on-error: true` alerts teams to emerging CVEs without blocking immediate pipeline merges when upstream vendor patches are pending.
- **Terminology**: Service container, `pg_isready`, `add-mask`, Concurrency cancel-in-progress, Ephemeral credential, Advisory audit, Actionlint.
- **Interview Questions & Answers**:
  1. *Q: Why use a real PostgreSQL service container in CI instead of SQLite or mocking?*
     A: SQLite and mocks hide PostgreSQL-specific behaviors: transactional DDL semantics, JSONB operators, identity sequences, and constraint enforcement. Real containers guarantee zero drift between CI test outcomes and production runtime.
  2. *Q: Why run secret scanning both locally (pre-push) and in CI with dual layers (custom script + Gitleaks)?*
     A: Local scanning prevents commits from leaking secrets before reaching remotes; CI dual scanning enforces this on PRs and combines project-specific token rules with broad enterprise secret signatures.
  3. *Q: Why is the dependency vulnerability audit job configured as advisory (`continue-on-error: true`)?*
     A: Third-party vulnerabilities may lack immediate upstream fixes. Treating audits as advisory gives security visibility without halting developer velocity on zero-day notices outside project control.
  4. *Q: How does GitHub Actions handle secrets and masking dynamically generated environment variables (e.g. `::add-mask::`)?*
     A: Calling `::add-mask::<value>` registers the string with the runner log filter, replacing all subsequent stdout/stderr occurrences with `***`, preventing accidental exposure in test or command output.
- **Practical Mistakes**: Relying on SQLite in CI while deploying PostgreSQL; hardcoding static tokens in CI workflow YAML; failing to set `fetch-depth: 0` for Gitleaks; letting blocking security audits break CI on unfixable third-party notices.
- **Revision Summary**: Milestone 6 establishes an automated, secure GitHub Actions CI pipeline with real PostgreSQL, dual secret scanning, and deterministic uv caching.

---

## Learning Notes — Milestone 5b: Audit Logs Schema Alignment, Applied Migration Immutability & Contract Testing

- **Concepts Covered**: Applied migration immutability (ADR-016), forward-migration repair, end-to-end request-ID contract consistency, foreign key ON DELETE RESTRICT on audit history, and reproduction-first bug fixing.
- **Definitions & Architecture**:
  - *Applied Migration Immutability (ADR-016, ADR-027)*: Never edit or delete an already applied migration. Schema corrections must always be enacted as forward migrations (`0003`) to maintain linear consistency across distributed environments.
  - *Data Loss Safeguards in Destructive Rebuilds*: Migration 0003 queries `SELECT count(*) FROM audit_logs` before dropping, aborting with `RuntimeError` if existing records are present to prevent unintentional data loss.
  - *API vs DB Contract Consistency*: The HTTP request-ID middleware allowed 1-64 character IDs, but the initial schema used `VARCHAR(36)`, causing truncation. The column size must always equal or exceed the maximum allowed upstream length.
  - *Audit History Permanence (`ON DELETE RESTRICT`)*: Tenant audit rows must outlive operational records and resist deletion if a tenant workspace is dropped, preserving forensic accountability.
  - *Deferred IP & User-Agent Storage*: Storing client IPs and user-agents without trusted reverse-proxy headers (e.g. `X-Forwarded-For` CIDR validation) introduces spoofing and privacy liabilities; such storage must be deferred until proxy infrastructure is architected.
- **Terminology**: Forward migration, Schema drift, Destructive migration guard, Constraint contract, Monotonic BIGINT identity, ON DELETE RESTRICT, Request ID truncation.
- **Example**: Reproducing the bug before fixing: a test asserting `audit_row.request_id == "A"*32 + "_" + "B"*29 + "-1"` failed on `VARCHAR(36)` before Migration 0003 and passed immediately after.
- **Interview Questions & Answers**:
  1. *Q: Why must database migrations in shared or production repositories never be edited after being applied?*
     A: Editing applied revisions alters migration checksums and histories, creating irreconcilable drift across staging, developer machines, and production instances that disrupts future migrations.
  2. *Q: Why should an audit_logs table configure ON DELETE RESTRICT on tenant workspace foreign keys?*
     A: Audit trails provide statutory and security compliance; configuring CASCADE would allow an attacker or accidental script deleting a tenant workspace to permanently erase the forensic record of their actions.
- **Practical Mistakes**: Editing migration 0002 directly to fix schema discrepancies; truncating request IDs silently in service code instead of expanding the database column; assuming client IP headers are authentic without reverse-proxy validation.
- **Revision Summary**: Milestone 5b establishes migration 0003, bringing audit_logs into complete alignment with the approved design while safeguarding migration immutability.

---

## Learning Notes — Milestone 5: Sessions, Refresh Token Rotation, Reuse Detection & Audit Trail

- **Concepts Covered**: Cryptographic opaque refresh tokens, token family rotation, automated reuse detection, HttpOnly/SameSite cookie security, CSRF defense-in-depth, immutable PostgreSQL audit logging, and defense-in-depth key sanitization.
- **Definitions & Architecture**:
  - *Opaque Refresh Tokens (ADR-024)*: High-entropy random strings (`secrets.token_urlsafe(48)`) stored as deterministic SHA-256 hashes; plaintext tokens are never stored in the database.
  - *Token Rotation & Family Trees*: Each refresh request issues a new token and marks the previous token revoked with a `replaced_by_id` pointer, preserving a traversal history under a shared `family_id`.
  - *Reuse Detection*: If an already revoked token is presented, the server treats it as evidence of token theft, immediately revoking all active tokens in the entire family in an isolated committed transaction.
  - *HttpOnly / SameSite=Strict Cookie (ADR-026)*: Refresh tokens are transmitted via browser cookies inaccessible to client-side JavaScript, mitigating XSS exfiltration.
  - *CSRF Defense-in-Depth*: Requiring the custom client header `X-Kestrel-Client: web` on mutating cookie-authenticated endpoints (`/refresh`, `/logout`), which browsers block cross-origin without CORS approval.
  - *Append-Only Audit Log (ADR-025)*: Immutable operational event stream (`audit_logs`) correlated with Structlog `request_id` and sanitized against sensitive credential keys.
- **Terminology**: Token family, Rotation chain, Reuse detection, Replaced-by pointer, SHA-256 hash digest, HttpOnly, SameSite=Strict, CSRF header, Audit trail, Request ID correlation.
- **Example**: `rotate_refresh_token()` looks up the presented token with `SELECT ... FOR UPDATE`; if `is_revoked`, it invalidates the entire family tree, commits, records an audit event, and raises `RefreshTokenReused`.
- **Interview Questions & Answers**:
  1. *Q: How does refresh token rotation with reuse detection protect users against token theft?*
     A: If an attacker intercepts a refresh token, either the legitimate user or the attacker will use it first. As soon as the other party attempts to use the now-revoked token, reuse is detected, and the entire session family is instantly terminated for both.
  2. *Q: Why store SHA-256 hashes of refresh tokens instead of raw values?*
     A: If database backups or replicas are compromised, attackers obtain only one-way cryptographic hashes, preventing them from forging valid refresh cookie requests.
  3. *Q: Why require a custom header like `X-Kestrel-Client` on cookie-authenticated refresh requests?*
     A: Modern browsers enforce `SameSite=Strict`, but requiring a custom header guarantees that standard HTML form submissions or cross-origin fetch calls cannot trigger refresh operations, as cross-origin custom headers trigger mandatory CORS preflights.
  4. *Q: Why must audit logging participate in the caller's transaction by default, but reuse detection commits immediately?*
     A: Routine audit records should roll back if the business operation fails (to prevent recording actions that never took effect). However, security breach responses like reuse detection must persist immediately even if the HTTP request returns an error.
- **Practical Mistakes**: Storing raw refresh tokens in plaintext; returning 401 on token reuse without revoking the sibling tokens; exposing detailed reuse error messages to the client; putting tokens or passwords in audit metadata details.
- **Revision Summary**: Milestone 5 delivers an enterprise-grade session lifecycle with automatic token theft detection and an unalterable audit trail.

---

## Learning Notes — Milestone 4: Authentication Core & Multi-Tenant Isolation

- **Concepts Covered**: Memory-hard password hashing with Argon2id, timing attack equalization, JWT stateless tokens vs live database authorization, mass-assignment defense, and workspace-scoped repository isolation.
- **Definitions & Architecture**:
  - *Argon2id*: Hybrid password hashing algorithm combining data-dependent and data-independent memory access; highly resilient against side-channel and GPU/ASIC brute-force attacks.
  - *Timing Equalization (`get_dummy_hash`)*: Executing password verification against a synthetic hash when an email is not found, equalizing response times to prevent username enumeration.
  - *Dynamic Database Authorization (ADR-021)*: Restricting JWT claims to `sub` (user UUID); loading active status and roles from PostgreSQL on every request to enable instantaneous access revocation.
  - *`WorkspaceScopedRepository` (ADR-022)*: Architectural pattern that automatically enforces tenant boundaries (`WHERE workspace_id = :id`) on all domain queries by construction.
  - *Mass Assignment Protection*: Pydantic model configuration (`extra="forbid"`) preventing malicious clients from injecting administrative fields (`role`, `is_active`) on public endpoints.
- **Terminology**: Argon2id, Timing attack, Subject claim (`sub`), Dummy hash, Repository pattern, Mass assignment, RBAC, Bearer scheme, Scope constraint.
- **Example**: `UserRepository(db, ws_id).list_users()` automatically applies `where(User.workspace_id == ws_id)`, making cross-tenant user leaks impossible.
- **Interview Questions & Answers**:
  1. *Q: Why store only the user ID in the JWT rather than embedding their role and workspace ID?*
     A: Embedding permissions makes revocation difficult; querying the database on each request ensures immediate enforcement if a user is deactivated or demoted.
  2. *Q: How does a dummy hash prevent account enumeration timing attacks?*
     A: Password verification takes ~50-100ms. If nonexistent accounts return immediately (< 1ms), attackers can measure latency to discover valid email addresses.
  3. *Q: Why use `extra="forbid"` on Pydantic request models?*
     A: Protects against mass assignment vulnerabilities where attackers submit undocumented payload fields (e.g. `role: "admin"`) hoping backend code persists them.
  4. *Q: Why hardcode JWT security constants (`HS256`, `iss`, `aud`) instead of reading them from environment variables?*
     A: Eliminates algorithm confusion attacks and ensures tokens cannot be generated or replayed across disparate environments or untrusted issuers.
- **Practical Mistakes**: Trusting JWT claims without checking `is_active` in the database; querying tenant data without repository scoping; setting JWT expiration too long without refresh tokens.
- **Revision Summary**: Milestone 4 establishes a hardened Argon2id + JWT authentication core, complete multi-tenant isolation, and zero-trust request authorization.

---

## Learning Notes — Milestone 3: Database Schema Design, Alembic & Identity Models

- **Concepts Covered**: Database migration lifecycle, schema drift detection, declarative naming conventions, UUIDv4 vs BIGINT, VARCHAR + CHECK vs PostgreSQL native ENUM, transactional savepoint testing isolation.
- **Definitions & Architecture**:
  - *Alembic Migration Lifecycle*: Versioned DDL scripts providing forward (`upgrade`) and backward (`downgrade`) schema state transitions; `alembic_version` stores the applied revision.
  - *Schema Drift*: Discrepancy between SQLAlchemy Python model definitions and live database tables, detected automatically via `alembic check`.
  - *Naming Convention*: Explicit naming dictionary (`ix_`, `uq_`, `ck_`, `fk_`, `pk_`) ensuring deterministic constraint names across PostgreSQL and Alembic autogeneration.
  - *Transactional Savepoints*: Running test cases within a nested transaction (`SAVEPOINT`); rolling back to the savepoint restores the database in microseconds without slow table dropping.
  - *CHECK Constraints vs Native ENUM*: String columns bounded by `CHECK (col IN (...))` allow fully transactional schema updates, whereas native PostgreSQL enums hinder rollback.
- **Terminology**: Revision, Head, Base, Savepoint, Schema drift, DDL, `gen_random_uuid()`, Autocommit, Foreign key RESTRICT.
- **Example**: `command.check(alembic_cfg)` compares `target_metadata` with DB schema and raises an exception if untracked model fields or missing migrations exist.
- **Interview Questions & Answers**:
  1. *Q: Why use transactional savepoints in pytest fixtures instead of rebuilding tables per test?*
     A: DDL table creation is slow (~100-500ms per test). Nested transactions (`SAVEPOINT`) allow test isolation with instantaneous rollbacks (< 1ms).
  2. *Q: What are the drawbacks of PostgreSQL native ENUMs compared to VARCHAR + CHECK constraints?*
     A: Native ENUM mutations cannot be rolled back inside transactions in many PG operations, values cannot easily be removed, and migration scripts require non-standard DDL.
  3. *Q: How does `alembic check` prevent uncommitted schema changes from breaking production?*
     A: It executes autogenerate comparison logic headlessly; if any model attribute does not match the migration history, the command exits with non-zero status.
  4. *Q: Why use `ON DELETE RESTRICT` for workspace-to-user relationships instead of `CASCADE`?*
     A: Prevents accidental bulk data deletion when deleting a workspace; requires explicit deliberate pruning of associated users first.
- **Practical Mistakes**: Passing database URLs containing `%` directly to `config.set_main_option()` (triggers `ConfigParser` crash); invoking `db_session.add()` before `begin_nested()` when expecting `IntegrityError`; running tests against development database instead of dedicated `_test` DB.
- **Revision Summary**: Milestone 3 establishes an immutable migration history, strict constraint-driven identity models, and zero-drift CI verification.

---

## Learning Notes — Milestone 2: Backend Skeleton & Probes

- **Concepts Covered**: Application factory pattern, dependency injection with `get_db`, Pydantic Settings & `SecretStr`, liveness vs readiness probes, request IDs and structured logging, sync vs async endpoints, and lockfile determinism.
- **Definitions & Architecture**:
  - *App Factory (`create_app`)*: Encapsulates application instantiation, allowing independent configuration for testing, development, and production environments.
  - *Dependency Injection (`get_db`)*: Yields database sessions per request, ensuring automatic connection cleanup in a `finally` block regardless of request outcome.
  - *`SecretStr`*: Masked string type in Pydantic that prevents credentials from leaking in logs, tracebacks, `str()`, or `repr()`.
  - *Liveness (`/health`) vs Readiness (`/health/ready`)*: Liveness confirms the web process is running; readiness confirms backing infrastructure (PostgreSQL) is operational to serve traffic.
  - *Request IDs (`X-Request-ID`)*: Distributed tracing identifier bound to task-local contextvars, attached to every log record and echoed in response headers.
  - *Sync vs Async Endpoints*: With synchronous SQLAlchemy 2.0, endpoints are plain `def`, allowing FastAPI to manage execution in an external threadpool without blocking the async event loop.
  - *Lockfile (`uv.lock`)*: Immutable dependency manifest pinning transitive packages across all development and deployment machines.
- **Terminology**: App factory, Dependency injection, `SecretStr`, Liveness probe, Readiness probe, Contextvars, `X-Request-ID`, Threadpool worker, Lockfile.
- **Example**: `client.get("/health/ready")` executes `SELECT 1`; if PostgreSQL is stopped, returns HTTP 503 `{"status": "unavailable", "checks": {"database": "fail"}}` with no leaked error text.
- **Interview Questions & Answers**:
  1. *Q: Why should readiness probes fail when dependencies are down, while liveness probes continue to succeed?*
     A: If liveness fails on database outage, orchestrators restart web containers in an unrecoverable crash loop; readiness failure simply halts incoming traffic until the database recovers.
  2. *Q: Why define FastAPI endpoints as plain `def` instead of `async def` when using synchronous SQLAlchemy?*
     A: Calling synchronous blocking database queries inside an `async def` endpoint blocks the single-threaded asyncio event loop; plain `def` endpoints are safely offloaded to FastAPI's threadpool.
  3. *Q: How does `SecretStr` prevent accidental secret leakage?*
     A: It overrides `__str__` and `__repr__` to display `**********`; developers must explicitly call `.get_secret_value()` to access the raw plaintext string.
  4. *Q: Why validate incoming `X-Request-ID` headers against a strict regex before binding?*
     A: Prevents log injection, header injection, and unconstrained memory allocation from malicious or malformed client identifiers.
  5. *Q: What problem does a lockfile (`uv.lock`) solve that `pyproject.toml` dependencies do not?*
     A: `pyproject.toml` declares version ranges; `uv.lock` pins the exact transitive dependency graph and cryptographic hashes, preventing unexpected breaking updates.
- **Practical Mistakes**: Concatenating connection strings with unescaped passwords; running blocking sync DB calls in `async def`; returning raw database exceptions in readiness error responses.
- **Revision Summary**: Milestone 2 delivers an unversioned health/readiness probe architecture, sanitized configuration, and correlation request logging using `uv` and FastAPI.

---

## Learning Notes — Milestone 1: Docker & PostgreSQL Containerization

- **Concepts Covered**: Image vs container lifecycle, persistent Docker volumes, localhost-only port binding, container healthchecks, and environment secret hygiene.
- **Definitions & Architecture**:
  - *Image vs Container*: An image (`postgres:17`) is an immutable, read-only template; a container is a stateful, running instance with an ephemeral writable layer.
  - *Named Volumes*: Storage managed by Docker outside the container's root filesystem; preserves database files across container restarts and destructions (`docker compose down`).
  - *Localhost Binding (`127.0.0.1:5432:5432`)*: Explicitly restricts listening sockets to the loopback interface, preventing exposure on local LAN or public networks.
  - *Healthchecks*: Active probes (e.g. `pg_isready`) reporting container readiness to Compose and dependent services before traffic is routed.
- **Terminology**: Image, Container, Named Volume, Daemon, Ephemeral layer, Loopback interface, `pg_isready`, Secret hygiene.
- **Example**: `docker compose down` destroys container instances while preserving `kestrel_pgdata`; `docker compose down -v` destroys both containers and volumes.
- **Interview Questions & Answers**:
  1. *Q: What is the difference between `docker compose down` and `docker compose down -v`?*
     A: `down` stops and removes containers and networks but leaves named volumes intact; `-v` removes volumes as well, resulting in permanent data loss.
  2. *Q: Why bind database ports to `127.0.0.1:5432:5432` instead of `5432:5432`?*
     A: `5432:5432` binds to `0.0.0.0`, exposing the database to the local network or public interfaces; `127.0.0.1` restricts access strictly to the local host machine.
  3. *Q: Why pin PostgreSQL to a specific major version (`postgres:17`) instead of `latest`?*
     A: Major database versions introduce breaking storage engine changes and require explicit migration tools (`pg_upgrade`); `latest` risks inadvertent breakage upon updates.
  4. *Q: How does `pg_isready` prevent race conditions in Docker Compose orchestration?*
     A: It verifies that the Postgres server is actively accepting connections rather than merely confirming that the container process has booted.
- **Practical Mistakes**: Forgetting `-v` deletes volumes or accidentally running `-v` in production; committing `.env` containing live secrets; binding database ports to `0.0.0.0`.
- **Revision Summary**: Milestone 1 establishes a reproducible, isolated PostgreSQL 17 environment with proven volume persistence and zero-secret exposure.

---

## Learning Notes — Milestone 0: Bootstrap & Foundations

- **Concepts Covered**: Monorepo layout, Git & secret hygiene, Conventional Commits with PR flow, and Architecture Decision Records (ADRs).
- **Definitions & Architecture**:
  - *Monorepo*: Single repository containing multiple co-evolving packages (`backend`, `frontend`, `infra`). Simplifies coordinated atomic PRs and shared types.
  - *Secret Hygiene*: Strict exclusion of credentials via `.gitignore`, pre-commit verification, and regex auditing. Crucial to prevent credential leaks to public GitHub.
  - *Branch & PR Flow*: Branch protection on `main`, isolated milestone branches (`milestone/00-bootstrap`), atomic PRs with checklist verification.
  - *ADRs*: Light, version-controlled records capturing context, decisions, and consequences for architectural choices.
- **Terminology**: Monorepo, Fernet, `percentile_cont`, JWT, Conventional Commits, Root commit.
- **Example**: Git pre-push check: `git check-ignore -v .env` returns `.gitignore:2:.env`, preventing accidental leak.
- **Interview Questions & Answers**:
  1. *Q: Why choose an ingest API over an LLM gateway proxy?*
     A: Telemetry records exact client-measured tokens and latency without putting our service in the inference critical path or holding provider keys.
  2. *Q: Why store prices directly on telemetry events instead of joining with a pricing table?*
     A: Snapshotting guarantees that historical cost analytics remain immutable even when providers change token prices later.
  3. *Q: Why can't latency percentiles (p50/p95/p99) be calculated from pre-aggregated rollups?*
     A: Percentiles cannot be mathematically averaged across time buckets; raw latency samples must be retained for accurate quantile queries.
  4. *Q: How do you enforce tenant isolation in a shared database?*
     A: Centralize all database operations in workspace-scoped repositories that mandate `workspace_id` parameters on every query.
- **Practical Mistakes**: Committing `.env` before configuring `.gitignore`; averaging p95 percentiles across hourly rollups; storing raw prompts containing PII/keys.
- **Revision Summary**: Milestone 0 establishes repository scaffolding, documentation invariants, and zero-secret git discipline before writing code.
