# Kestrel Frontend

React + TypeScript + Vite single-page dashboard for **Kestrel AI Control Center**.

## Commands

Run all commands from `frontend/` (Node 24 pinned in `.nvmrc`):

```bash
npm ci                 # Install exact locked dependencies
npm run dev            # Start Vite dev server at http://127.0.0.1:5173
npm run lint           # ESLint (TypeScript, React Hooks, jsx-a11y)
npm run format:check   # Prettier check
npm run typecheck      # Strict TypeScript check (tsc -b --noEmit)
npm test -- --run      # Vitest unit, token contrast, hex-scan, router, and axe a11y tests
npm run build          # Production build to dist/ (tree-shakes /design-system)
```

## Viewing the Design System

The interactive `/design-system` catalog renders only when `import.meta.env.DEV` is `true` and is excluded from production bundles.

```bash
cd frontend
npm run dev
```

Open `http://127.0.0.1:5173/design-system`.

## Structure

- `public/theme-init.js` — external head script reading `localStorage["kestrel.theme"]` before paint (no inline scripts).
- `src/styles/tokens.css` — canonical light (`:root`) and dark (`.dark`) CSS variables + reduced-motion rules.
- `src/app/` — theme provider (`theme.tsx`), navigation registry (`nav.ts`), and route builder (`router.tsx`).
- `src/components/ui/` — shadcn/ui copy-in primitives (`Button`, `Card`, `Badge`).
- `src/components/layout/` — `AppShell`, `Sidebar`, `Topbar`, `PageHeader`.
- `src/components/common/` — `DeltaBadge`, `StatCard`, `RangeTabs`, `SimpleTable`, `ProgressBarList`, `Skeleton`, `EmptyState`, `ErrorState`, `ThemeToggle`, `StatusDot`.
- `src/components/charts/` — tree-shaken ECharts (`echarts.ts`, `useChartTheme.ts`, `Sparkline.tsx`, `ChartCard.tsx`).
- `src/pages/` — `DashboardPage`, `NotFoundPage`, dev-only `DesignSystemPage`.

## Adding Components & Design Rules

- **Adding shadcn/ui components**: run `npx shadcn@latest add <component>` from `frontend/`, verify `@/lib/utils` imports, and style exclusively with semantic token utilities.
- **Tokens rule**: all hex color literals belong strictly in `src/styles/tokens.css` (enforced by automated test in `src/test/tokens-and-config.test.ts`). Charts read runtime CSS custom properties via `useChartTheme`.
- **Single-origin `/api` proxy**: `vite.config.ts` proxies `/api/*` to `http://127.0.0.1:8000` (`changeOrigin: true`). Leave `VITE_API_BASE_URL=` empty in local `.env` files, and never place secrets in `VITE_*` variables.
