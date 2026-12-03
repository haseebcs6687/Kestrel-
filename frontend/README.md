# Kestrel Frontend

React + TypeScript + Vite single-page dashboard for **Kestrel AI Control Center**.

## Auth Architecture

- **In-memory access token**: Stored strictly in module memory (`src/lib/api/tokenStore.ts`); never written to `localStorage`, `sessionStorage`, `indexedDB`, cookies, URLs, DOM, or React Query cache.
- **HttpOnly cookie refresh + CSRF**: `/api/v1/auth/refresh` and `/api/v1/auth/logout` authenticate via the `kestrel_refresh` HttpOnly cookie with header `X-Kestrel-Client: web`.
- **Single-flight + Web Locks**: Concurrent 401s share one in-flight `refreshSession()` promise (`src/lib/api/session.ts`) wrapped in `navigator.locks` across tabs so rotating cookies never trip reuse detection; `AuthProvider` deduplicates bootstrap under `React.StrictMode`.
- **Guards & redirects**: `RequireAuth` redirects to `/login?next=<encoded>` (or `?reason=expired`) validated by `safeNextPath`; `PublicOnly` sends authenticated users to `/dashboard`; `queryClient.clear()` clears caches on login and logout.

## Running Locally

Start both backend and frontend in separate terminals (ensure `docker compose up -d` is running):

```bash
# Terminal 1 — Backend API (127.0.0.1:8000)
cd backend
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend SPA (127.0.0.1:5173)
cd frontend
npm run dev
```

Open `http://127.0.0.1:5173` (dev-only design catalog: `http://127.0.0.1:5173/design-system`).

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
npm test -- --run      # Vitest unit, auth, guard, contrast, hex-scan & axe tests
npm run build          # Production build to dist/
```

## Rules

- **Tokens**: Hex colors belong exclusively in `src/styles/tokens.css` (charts read CSS variables at runtime).
- **Storage**: Browser storage holds only `kestrel.theme` and `kestrel.sidebar` (`src/lib/storage.ts`).
- **Proxy**: Leave `VITE_API_BASE_URL=` empty for same-origin `/api` proxying; never put secrets in `VITE_*` vars.
