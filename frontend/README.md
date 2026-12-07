# Kestrel Frontend

React + TypeScript + Vite single-page dashboard for **Kestrel AI Control Center**.

## Auth Architecture

- **In-memory access token**: Stored strictly in module memory (`src/lib/api/tokenStore.ts`); never written to `localStorage`, `sessionStorage`, `indexedDB`, cookies, URLs, DOM, or React Query cache.
- **HttpOnly cookie refresh + CSRF**: `/api/v1/auth/refresh` and `/api/v1/auth/logout` authenticate via the `kestrel_refresh` HttpOnly cookie with header `X-Kestrel-Client: web`.
- **Single-flight + Web Locks**: Concurrent 401s share one in-flight `refreshSession()` promise (`src/lib/api/session.ts`) wrapped in `navigator.locks` across tabs so rotating cookies never trip reuse detection; `AuthProvider` deduplicates bootstrap under `React.StrictMode`.
- **Guards & redirects**: `RequireAuth` redirects to `/login?next=<encoded>` (or `?reason=expired`) validated by `safeNextPath`; `PublicOnly` sends authenticated users to `/dashboard`; `queryClient.clear()` clears caches on login and logout.

## Analytics Data Layer & Dashboard

- **Range & workspace helpers (`src/lib/analytics/range.ts`)**: `parseRange()` defaults invalid `?range=` params to `"24h"`; `rangeToParams(range, now)` floors `to` to the current UTC minute, computes `[from, to)` ending in `"Z"`, and chooses `"hour"` (`24h`/`7d`) or `"day"` (`30d`); `isDemoWorkspace(slug)` identifies `demo-*` workspaces.
- **Runtime validators & hooks (`src/lib/api/analytics/`)**: Hand-written response guards validate every summary, timeseries, breakdown, and usage-events payload (`^\d+\.\d{8}$` money strings, non-negative integer counts, finite/nullable latency, valid literals) and throw `ApiError` (`kind: "contract"`, `"Unexpected response from the server."`) without echoing response text. TanStack Query keys key strictly by range/parameters (never timestamps), compute `from`/`to` at fetch time (`staleTime: 30_000`, `refetchInterval: 60_000`, `refetchIntervalInBackground: false`, `refetchOnWindowFocus: true`), avoid `keepPreviousData`, and retry once only on network/5xx errors.

- **Setup Pages (`src/pages/ApiKeysPage.tsx`, `src/pages/PricingPage.tsx`)**:
  - **`/api-keys`**: Admin-only (`CONFIGURE` nav hides it from viewers; direct viewer access renders `"Admin access required"` with zero requests). Create dialog, one-time secret reveal modal kept only in component state (`gcTime: 0` + `mutation.reset()` on close), and `AlertDialog` revocation.
  - **`/pricing`**: Accessible to all signed-in users (`Model prices` `limit=100` + `Unpriced models` 90d). Admins can create immutable rules (using `BigInt`/string decimal validation without float math, prefilling from unpriced rows) and trigger `Backfill costs`. See [`../docs/REAL_DATA_GUIDE.md`](../docs/REAL_DATA_GUIDE.md) for onboarding.

### 1. (Optional) Seed Demo Data on the Dev Database

```powershell
cd backend
# Dry run (no writes):
uv run python -m app.cli.seed_demo --days 30 --events-per-day 2000

# Seed 60,000 deterministic demo events into the dev database:
$env:KESTREL_DEMO_PASSWORD = "<choose 12+ characters>"
uv run python -m app.cli.seed_demo --confirm --days 30 --events-per-day 2000

# Optional cleanup:
# uv run python -m app.cli.seed_demo --reset --confirm
```

### 2. Start Backend & Frontend

Start both backend and frontend in separate terminals (ensure `docker compose up -d` is running):

```bash
# Terminal 1 — Backend API (127.0.0.1:8000)
cd backend
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend SPA (127.0.0.1:5173)
cd frontend
npm run dev
```

Open `http://127.0.0.1:5173` and sign in as `demo@example.com` with your chosen `KESTREL_DEMO_PASSWORD` (dev-only design catalog: `http://127.0.0.1:5173/design-system`).

### Troubleshooting

- **"Can't reach the server" screen**: Backend uvicorn is not running on `127.0.0.1:8000` or `/api` proxy timed out; start uvicorn and click **Retry**.
- **Stale refresh cookie / stuck login loop**: Clear site cookies for `127.0.0.1` or sign in again (`/login`).
- **Port 5173 or 8000 already in use**: `strictPort: true` exits rather than switching ports (required for single-origin cookies); stop the conflicting process.

## Commands & Checks

```bash
npm ci                 # Install exact locked dependencies (Node 24 in .nvmrc)
npm run lint           # ESLint (TypeScript, React Hooks, jsx-a11y)
npm run format:check   # Prettier check
npm run typecheck      # Strict TypeScript check (tsc -b --noEmit)
npm test -- --run      # Vitest unit, validator, dashboard, setup-pages, contrast & axe tests
npm run build          # Production build to dist/
```

### Live Contract Check (Excluded from CI & `npm test`)

Requires a running backend + Vite proxy seeded with demo data, and explicit environment variables (never skips on missing vars); verifies analytics contracts plus `/api-keys` create/list/revoke, `/pricing` create/unpriced/backfill, and no future events:

```powershell
cd frontend
$env:VITE_API_BASE_URL = "http://127.0.0.1:5173"
$env:KESTREL_LIVE_BASE_URL = "http://127.0.0.1:5173"
$env:KESTREL_LIVE_EMAIL = "demo@example.com"
$env:KESTREL_LIVE_PASSWORD = "<choose 12+ characters>"
npm run test:live
```

## Rules

- **Tokens**: Hex colors belong exclusively in `src/styles/tokens.css` (charts read CSS variables at runtime).
- **Storage**: Browser storage holds only `kestrel.theme` and `kestrel.sidebar` (`src/lib/storage.ts`).
- **Proxy**: Leave `VITE_API_BASE_URL=` empty for same-origin `/api` proxying; never put secrets in `VITE_*` vars.
