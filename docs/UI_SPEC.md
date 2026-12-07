# Kestrel UI & Design System Specification

## 1. Principles
- **Professional**: Clean visual hierarchy, crisp typographic contrast, and disciplined color usage suited to production observability teams.
- **Calm**: Generous whitespace, muted surfaces, and restrained elevation (`0 5px 20px -6px rgba(116, 120, 141, 0.1)`); zero decorative noise or gratuitous animations.
- **Data-First**: Telemetry metrics, trends, error rates, and cost breakdowns lead every screen. Chrome recedes cleanly behind numbers and status signals.

---

## 2. Design Tokens

Derived visually from the Minia public demo (no code, markup, class names, SVG, images, or stylesheet text copied). All theme tokens live in `frontend/src/styles/tokens.css` as CSS custom properties bound to Tailwind utility tokens; components must never hardcode hex colors.

### Color & Surface Tokens (Light vs Dark)

| Role | CSS Variable | Light Value | Dark Value | Notes |
|---|---|---|---|---|
| Primary accent | `--primary` | `#5156be` | `#5156be` | Indigo brand accent; white fg (`6.13:1`) |
| Primary foreground | `--primary-foreground` | `#ffffff` | `#ffffff` | AA text on primary (`6.13:1`) |
| Secondary / muted UI | `--secondary` | `#5e6275` | `#6c7185` | Light WCAG fix from `#74788d` (`6.03:1`) |
| Focus ring | `--ring` | `#5156be` | `#858af0` | Dark WCAG fix from `#5156be` (`4.08:1` vs `313533`) |
| Body background | `--background` | `#ffffff` | `#313533` | Matches reference `--bs-body-bg` |
| Body foreground | `--foreground` | `#313533` | `#adb5bd` | `12.44:1` (L), `6.00:1` (D) |
| Heading foreground | `--heading-foreground` | `#313533` | `#ffffff` | High-contrast titles & KPI figures |
| Card background | `--card` | `#ffffff` | `#2c302e` | Reference `--bs-secondary-bg` |
| Card foreground | `--card-foreground` | `#313533` | `#e2e6ea` | `12.44:1` (L), `10.67:1` (D) |
| Muted surface | `--muted` | `#f8f9fa` | `#2f3331` | Reference `--bs-tertiary-bg` |
| Muted foreground | `--muted-foreground` | `#5f6368` | `#98a0a8` | `6.05:1` (L), `5.05:1` (D on card) |
| Border | `--border` | `#e9e9ef` | `#383d3b` | Reference `--bs-border-color` |
| Sidebar background | `--sidebar` | `#fbfaff` | `#2c302e` | Reference `--bs-sidebar-bg` / `--bs-sidebar-dark-bg` |
| Topbar background | `--topbar` | `#ffffff` | `#2c302e` | Reference `--bs-header-bg` |
| Success (accent / soft fg / soft bg) | `--success` / `--success-fg` / `--success-bg` | `#2ab57d` / `#13734b` / `#e6f7f0` | `#2ab57d` / `#6ee7b7` / `#1b382d` | `5.28:1` (L), `8.35:1` (D) |
| Info (accent / soft fg / soft bg) | `--info` / `--info-fg` / `--info-bg` | `#4ba6ef` / `#0c5488` / `#e7f3fd` | `#4ba6ef` / `#7dd3fc` / `#1b3244` | Informational banners/pills |
| Warning (accent / soft fg / soft bg) | `--warning` / `--warning-fg` / `--warning-bg` | `#ffbf53` / `#8a5200` / `#fff5db` | `#ffbf53` / `#fcd34d` / `#3b3019` | `5.88:1` (L), `8.97:1` (D) |
| Danger (accent / soft fg / soft bg) | `--danger` / `--danger-fg` / `--danger-bg` | `#fd625e` / `#b4231f` / `#feeceb` | `#fd625e` / `#fca5a5` / `#3f2222` | `5.75:1` (L), `7.56:1` (D) |

---

## 3. Typography
- **Font Family**: `"IBM Plex Sans", sans-serif` served via self-hosted `@fontsource/ibm-plex-sans` (`latin` subset, weights `400`, `500`, `600` only; zero external CDNs).
- **Base Font Size**: `0.875rem` (`14px`), matching `--bs-body-font-size`.
- **Scale**:
  - Page title: `1.25rem` (`20px`, `font-semibold`), Section heading: `1rem` (`16px`, `font-semibold`), Card title: `0.9375rem` (`15px`, `font-medium`), Body: `0.875rem` (`14px`), Caption/table header: `0.75rem` (`12px`), Tabular numerals (`tabular-nums`) on all KPIs, costs, counts, and timestamps.

---

## 4. Layout & Spacing
- **Spacing Scale**: `4px` base grid (`4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`).
- **Sidebar**: Fixed desktop persistent rail from `lg` (`1024px`) upward: expanded width `250px` (`15.625rem`), collapsed icon rail `70px` (`4.375rem`). Below `1024px`, renders as a modal drawer overlay with focus trap, backdrop click, and `Escape` dismissal. State persists under `localStorage["kestrel.sidebar"]`.
- **Topbar**: Height `70px` (`4.375rem`), displays mobile/collapse toggle, `ThemeToggle` (`kestrel.theme` default light), and user menu placeholder (`"Not signed in"` until Milestone 10b).
- **PageHeader**: Displays page `<h1>` title and breadcrumb trail above main workspace content.
- **Surfaces**: Card border radius `0.25rem` (`4px`); card shadow `0 5px 20px -6px rgba(116, 120, 141, 0.1)`.
- **Responsive Grid**: KPI `StatCard` grids flow `1` column (mobile) -> `2` columns (`sm`/`md`) -> `4` columns (`lg+`).

---

## 5. Navigation Architecture

Navigation items live declaratively in `frontend/src/app/nav.ts` with an `enabled: boolean` flag. Only items with `enabled: true` render in the sidebar; disabled items remain hidden until their milestone lands.

- **MENU**: `Dashboard` (enabled in M10a/M12), `Usage`, `Costs`, `Performance`, `Alerts`
- **CONFIGURE**: `Providers`, `API Keys`, `Users`
- **ADMIN**: `Audit Log`, `Settings`

Active route links set `aria-current="page"`.

---

## 6. Components
- **Layout**: `AppShell` (skip link, `<header>`, `<nav>`, `<main>`), `Sidebar`, `Topbar`, `PageHeader`
- **Core UI**: `Button` (`primary`, `secondary`, `ghost`, `destructive`; `sm`/`md`/`lg`), `Card`, `Badge`, `DeltaBadge`, `StatCard` (full wrapping label, never truncated), `RangeTabs` (`24h`, `7d`, `30d` with roving `tabindex` and Left/Right arrow navigation), `SimpleTable`, `ProgressBarList`, `Skeleton`, `EmptyState`, `ErrorState`, `ThemeToggle`, `StatusDot`
- **Data Visualization**: `Sparkline` and `ChartCard` backed by tree-shaken Apache ECharts (`line`, `bar`, `grid`, `tooltip`, `legend`, canvas renderer) + `useChartTheme` reading runtime CSS variables.

---

## 7. Chart Conventions
- **Palette**: Primary data series use the Indigo family (`#5156be`, `#858af0`). Semantic green (`#2ab57d`), red (`#fd625e`), and amber (`#ffbf53`) are reserved **exclusively** for status series (success, error, warning/degraded).
- **Axes & Labels**: Line and bar charts label both X (time/category) and Y (units/counts) axes clearly.
- **Accessibility**: Every chart container carries `role="img"` and a descriptive `aria-label` summarizing the series/range; an expandable accessible data table fallback is planned for analytical screens (M12).
- **Pie / Donut Rule**: Never render pie or donut charts with more than 5 slices; aggregate long-tail categories or use horizontal bar / `ProgressBarList` instead.

---

## 8. State Patterns & Delta Semantics
- **States**: Every data-backed card or view implements `loading` (`Skeleton`), `empty` (`EmptyState` with actionable guidance), and `error` (`ErrorState` displaying sanitized failure message + Retry button).
- **Delta Semantics**: Every KPI delta specifies both `direction` (`"up" | "down" | "flat"`) and `polarity` (`"higher_is_better" | "lower_is_better" | "neutral"`):
  - Neutral polarity (e.g. request volume, total tokens) or zero change (`"flat"`) -> neutral slate tone.
  - Improvement (`up` + `higher_is_better`, or `down` + `lower_is_better` such as latency drop) -> green good tone.
  - Regression (`down` + `higher_is_better`, or `up` + `lower_is_better` such as cost spike) -> red bad tone.
  - Visually hidden `sr-only` text always announces direction; for `higher_is_better`/`lower_is_better` it includes quality (`"Down 14%, improvement"` or `"Up 9%, regression"`), while `neutral` states direction without a quality claim (`"Up 14%"`).

---

## 9. Accessibility Standards
- WCAG AA minimum contrast (`>= 4.5:1` normal text & soft badges, `>= 3.0:1` UI focus rings) verified automatically by unit test across both light and dark themes.
- Keyboard-first operation: visible `:focus-visible` rings, skip-to-main-content link, roving `tabindex` on `RangeTabs`, `Escape` and focus trap on mobile drawer.
- Semantic HTML landmarks (`<header>`, `<nav>`, `<main>`), `aria-current="page"` on active links, and `prefers-reduced-motion: reduce` disabling transitions and spinner motion.

---

## 10. Page-by-Page Map

| Page | Purpose | Data Source (Endpoint) | Key Components | Milestone |
|---|---|---|---|---|
| Login | Authenticate operator into workspace | `/api/v1/auth/login` | `AuthLayout`, `Card`, `Button`, alert | M10b |
| Register | Provision new admin user & workspace | `/api/v1/auth/register` | `AuthLayout`, `Card`, field validation | M10b |
| Dashboard | Executive summary of usage, cost & health | `/api/v1/analytics/{summary,timeseries,breakdown}` & `/api/v1/usage/events` | `StatCard`, `DeltaBadge`, `RangeTabs`, `ProgressBarList`, `SimpleTable`, lazy ECharts | M12a |
| Usage | Searchable feed & token volume breakdown | `/api/v1/usage/events` & `/api/v1/analytics/breakdown` | `RangeTabs`, `ChartCard`, `SimpleTable`, filters | M12c |
| Costs | Workspace spend by model, app & provider | `/api/v1/analytics/{breakdown,cost-anomalies}` & `/api/v1/pricing/unpriced` (every cost figure must display `cost_coverage`) | `StatCard`, `ChartCard`, `ProgressBarList` | M12c |
| Performance | Latency, p95 duration & error trends | `/api/v1/analytics/{timeseries,latency-distribution,breakdown}` | `StatCard`, `ChartCard`, `StatusDot` | M12c |
| Pricing | View model list prices, unpriced models & backfill costs | `/api/v1/pricing/{models,unpriced,backfill}` | `SimpleTable`, `Dialog`, `AlertDialog` | M12b |
| Providers | Configure upstream provider defaults | Provider endpoints | `SimpleTable`, `Card`, `Button` | M13 |
| Alerts | Alert rules, thresholds & incident log | Alert endpoints | `SimpleTable`, `Badge`, `StatusDot` | M14 |
| API Keys | Create, list & revoke workspace ingest keys (Admin only) | `/api/v1/api-keys` | `SimpleTable`, `Button`, reveal-once modal, `AlertDialog` | M12b |
| Users | Manage members, roles & password resets | `/api/v1/users` | `SimpleTable`, `Badge`, `Button` | M15 |
| Audit Log | Immutable workspace security audit trail | `/api/v1/audit-logs` | `SimpleTable`, filter controls, `Badge` | M15 |
| Settings | Workspace retention, budgets & defaults | Workspace settings endpoints | `Card`, `Button`, form controls | M15 |

---

## 10b. Auth Views & User Menu (M10b)
- **`AuthLayout`**: Standalone unchromed view (no sidebar or topbar) with `ThemeToggle` in header, centered Kestrel brand + short tagline, single `Card` container, and footer link toggling `/login` and `/register`.
- **`LoginPage` (`/login`)**: Fields: `Email` (`autoComplete="username"`), `Password` (`autoComplete="current-password"` + Show/Hide toggle `aria-pressed`), submit (`"Signing in…"` while pending, double-submit blocked). States: `?reason=expired` info banner, `role="alert"` focused on error; password cleared on failure while email persists.
- **`RegisterPage` (`/register`)**: Fields: `Email` (`autoComplete="email"`), `Password` (`autoComplete="new-password"`, live `"12–128 characters"` helper turning error state), `Workspace name` (`2–120 characters`). Server 422 errors highlight fields with safe client copy; 403 disabled & 409 conflict display safe alerts; auto-logins or redirects to `/login` with `"Account created. Please sign in."`.
- **`UserMenu` (Topbar)**: Replaces `"Not signed in"` when authenticated. Trigger shows visually truncated email (`aria-label` holds full email); dropdown displays email, workspace name, role `Badge`, and `Sign out` item (`Escape` closes & restores trigger focus).

---

## 10c. Dashboard View Specification (M12a)
- **Header & Toolbar**: Page title `"Dashboard"`, URL-synced `RangeTabs` (`?range=24h|7d|30d` via `useSearchParams` + `parseRange`, never `localStorage`), manual `Refresh` button (disabled while fetching) with `aria-live="polite"` announcement `"Updated at HH:MM UTC"`, and visible `"Last updated HH:MM:SS UTC"` label. Demo workspaces (`slug.startsWith("demo-")`) display `role="status"` banner `"Sample data — this is a demo workspace"`.
- **Row 1 (KPI StatCards, 1/2/4 responsive columns, equal-height flex stretch with bottom-pinned `h-11` sparklines)**: Requests (`formatCompactNumber` shows full integer with commas `< 1,000,000` and `1.2M` `>= 1,000,000`, `title` exact integer, `neutral` delta); Tokens (`formatCompactNumber`, `"measured X% / estimated Y%"`, `neutral` delta); Estimated cost (`formatUsd`, inline `"Priced: N% of requests · Partial"` if coverage `< 100%` + `"N requests unpriced"` + `"Estimated at list price"`, or `"—"` + `"No prices configured"` when `priced_requests === 0`, `lower_is_better` delta or `"Not comparable"` only when prior requests `> 0` and coverage shifted `> 10 pp`); Error rate (`2` decimals, `"N of M requests failed"`, percentage-point `lower_is_better` delta). Every card shows `"New"` when `previous.requests === 0`. Sparklines filter `!point.partial`.
- **Row 2 (Requests & Providers)**: `"Requests over time"` stacked bar chart (primary successful, danger errors; `partial` buckets at opacity `0.45` with `"(partial)"` tooltip suffix; top-right legend, `"UTC"` at x-axis end, hourly spans `> 48 h` formatted as `"Dec 1 13:00"` while daily keeps `"Nov 6"`) beside `"By provider"` top 5 `ProgressBarList`.
- **Row 3 (Latency & Models)**: `"Latency (successful requests)"` (`p50`/`p95`/`p99` distinct indigo shades & solid/dashed/dotted styles, `connectNulls: false`, header `p95 <value>` + `lower_is_better` delta, top-right legend, `"UTC"` at x-axis end) beside `"Top models"` top 5 5-column `SimpleTable` (`Model` + muted provider second line, `Requests`, `Tokens`, `Est. cost`, `p95` single-line `whitespace-nowrap`).

---

## 10d. API Keys & Pricing Setup Pages (M12b)
- **`/api-keys` (Admin only under `CONFIGURE`)**: Hidden from non-admin sidebar navigation; viewer visits render `"Admin access required"` and fire zero `/api/v1/api-keys` requests. Admin view lists keys (prefix, status badge, UTC timestamps) with Create dialog (focused input, `0 / 120` counter, Enter submit, `409` 20-key message, `422` field errors), Reveal-once dialog (plaintext held strictly in component state; `gcTime: 0` and `mutation.reset()` clear it on close; clipboard copy + manual fallback + `aria-live="polite"`), and Revoke `AlertDialog` confirmation.
- **`/pricing` (All signed-in users under `CONFIGURE`)**: Shows `"Model prices"` (`limit=100` with `"Showing the first 100 prices."` hint when full, `formatPricePer1M` plain integer/BigInt formatting keeping 2–8 decimals, `http`/`https` source links rendered only when validated without userinfo) and `"Unpriced models"` (last 90 days). Viewers have read-only access with zero action buttons; admins get `"Add price"` (including unpriced row prefill, client `BigInt`/string decimal checks for `0..100000`, `2000-01-01`..`UTC today + 366d` dates, immutable note, `409` duplicate handling) and `"Backfill costs"` `AlertDialog` that updates unpriced rows and invalidates pricing + analytics queries.
- **Row 4 (`Recent requests`)**: Tabs `All` / `Success` / `Failed` (`status=success|error`, `limit=10`), UTC timestamp, React text escaping for API strings, Status `"Success"` / `"Error"` + `error_type`, and Cost (`formatUsd` or `"—"`).
- **States, Chart Safety & Splitting**: Per-card `aria-busy` skeletons, per-card `ErrorState` + isolated `Retry` (`"Unexpected response from the server."` on contract failure), empty range `"No events in this range."` / `"Try 7d or 30d."`, no-data-ever onboarding `"No telemetry yet"`, `<details><summary>Show data table</summary>` fallback tables on both charts, pure option builders in `chartOptions.ts` with `renderMode: "richText"` (no HTML string formatters or `dangerouslySetInnerHTML`), and `React.lazy` + `Suspense` splitting so ECharts never loads on `/login` or `/register`.

---

## 11. Deliberate Deviations from the Reference
1. **Secondary Text / Muted Contrast (Light & Dark)**: Reference `--bs-secondary` (`#74788d` on `#ffffff` = `4.36:1`) and dark `rgba(173, 181, 189, 0.75)` on `#2c302e` (`4.35:1`) fall just below `4.5:1`. Adjusted to `#5e6275` (`6.03:1`), light `--muted-foreground: #5f6368` (`6.05:1`), and dark `--muted-foreground: #98a0a8` (`5.05:1`), plus dark `--card-foreground: #e2e6ea` (`10.67:1`).
2. **Dark Focus Ring (`--ring`)**: Reference primary `#5156be` on dark background `#313533` achieves `2.03:1` (below `3.0:1`). Dark `--ring` uses `#858af0` (`4.08:1`) while retaining `#5156be` for `--primary` fills (`6.13:1` with `#ffffff`).
3. **Soft Badge Text Pairs**: Reference semantic accents (`#2ab57d`, `#fd625e`, `#ffbf53`) fail AA text contrast on light soft fills, so soft badge foreground tokens darken (`#13734b`, `#b4231f`, `#8a5200`) in light mode and lighten (`#6ee7b7`, `#fca5a5`, `#fcd34d`) in dark mode to exceed `5.2:1`.
4. **No Template Assets or Inline Scripts**: Zero Bootstrap stylesheets, jQuery/VectorMap scripts, CDN font links, or template icons/SVGs are used; icons come from `lucide-react` and fonts from self-hosted `@fontsource/ibm-plex-sans`.
