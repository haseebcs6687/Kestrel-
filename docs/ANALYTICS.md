# Kestrel Analytics API Specification

All analytics endpoints live under `/api/v1/analytics`, execute synchronously (`def`) against PostgreSQL inside workspace-isolated parameterized SQL queries, require a valid JWT bearer token (`CurrentUser` — Admin or Viewer; API keys return `401`), and bind `workspace_id` strictly from the authenticated caller.

## Common Query Parameters & Validation
- `from`, `to`: Timezone-aware ISO-8601 datetimes normalized to UTC (`[from, to)` — `from` inclusive, `to` exclusive). Naive datetimes trigger `422`. Defaults: `to = get_now()`, `from = to - 24 hours` (`get_now()` is an overridable FastAPI dependency returning UTC `now`).
- **Bounds**: `from < to`, span `<= 92 days`, and `to <= now + 5 minutes` (else sanitized `422` without input echo).
- `provider`, `model`, `app_name`: Optional exact-match, case-sensitive string filters (`1..128` characters). Values are strictly parameter-bound in SQL.
- **Statement Timeout**: Every analytics query runs `SELECT set_config('statement_timeout', :timeout, true)` (`ANALYTICS_STATEMENT_TIMEOUT = "10s"`). Cancelled queries raise `AnalyticsTimeout`, mapped to HTTP `503 {"detail": "Analytics query timed out"}`.

## Core Metric Semantics
- **Latency (`avg_latency_ms`, `p50_latency_ms`, `p95_latency_ms`, `p99_latency_ms`)**: Computed exclusively over successful requests (`status = 'success'`) using PostgreSQL continuous interpolation (`percentile_cont`), rounded to `1` decimal ms (`null` when 0 successful requests exist).
- **Reliability**: `requests` (`COUNT(*)`), `errors` (`COUNT(*) FILTER (WHERE status = 'error')`), and `error_rate = errors / requests` rounded to `4` decimals (`0.0` when `requests = 0`).
- **Tokens**: Integer sums `input_tokens`, `output_tokens`, `total_tokens`, plus `measured_total_tokens` and `estimated_total_tokens` split by `token_source`.
- **Cost & Coverage (ADR-042, ADR-045)**: `estimated_cost_usd` sums `estimated_cost_usd` where `cost_basis = 'list_price'` in SQL `NUMERIC` (never binary `float`) and serializes via `format_usd` as an 8-decimal plain string (`^\d+\.\d{8}$`, `"0.00000000"` when empty). Both `priced_requests` and `unpriced_requests` are always returned, with `cost_coverage = priced_requests / requests` rounded to `4` decimals (`null` when `requests = 0`).

## Endpoints
| Method | Path | Extra Parameters & Bounds | Response Shape |
|---|---|---|---|
| `GET` | `/api/v1/analytics/summary` | Common filters only | `{"period": {"from","to"}, "current": M, "previous": M, "filters": {...}}`; `previous` spans `[from - span, from)`. |
| `GET` | `/api/v1/analytics/timeseries` | `interval=hour\|day` (default `hour` if span `<= 48h`, else `day`; `hour <= 14d`, `day <= 92d`) | `{"interval", "points": [...]}` zero-filled via `generate_series`, aligned with `date_trunc(..., 'UTC')`, with `partial: true` on partial boundary buckets. |
| `GET` | `/api/v1/analytics/breakdown` | `by=provider\|model\|app` (required), `sort=requests\|cost\|tokens\|errors\|p95` (default `requests`), `limit` (`1..50`, default `10`) | `{"by", "total_groups", "items": [...]}` sorted descending with ascending group-key tie-break; `share_of_requests` divides by all window requests. |
| `GET` | `/api/v1/analytics/latency-distribution` | Common filters only | `{"unit": "ms", "successful_requests", "buckets": [...]}` over fixed edges `[0,100), [100,250), [250,500), [500,1000), [1000,2000), [2000,5000), [5000,10000), [10000,null)`. |
| `GET` | `/api/v1/analytics/cost-anomalies` | `factor` (`2..20`, default `3`), `min_cost_usd` (`>=0`, default `0.01`), `baseline_days` (`3..14`, default `7`) | `{"parameters", "note": "Costs are estimates at list price", "unpriced_requests", "anomalies": [...]}` (max `100`, `day DESC, cost DESC`). |

### Cost Anomaly Detection Rule (FR-12)
For each `(UTC day, app_name)` with events inside `[from, to)`:
1. Look back `[day - baseline_days, day - 1]` (this window may extend before `from`). Days without events count as `$0` only when the app has `>= 3` active days with events in the baseline window.
2. Compute `baseline_usd = ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY daily_cost), 8)`.
3. Flag the day when `active_days >= 3` AND `day_cost >= min_cost_usd` AND either `baseline_usd == 0` (`ratio = null`) or `day_cost >= factor * baseline_usd`.

## Example Usage
```bash
curl.exe -X GET "http://127.0.0.1:8000/api/v1/analytics/summary?provider=openai" \
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>"

curl.exe -X GET "http://127.0.0.1:8000/api/v1/analytics/timeseries?from=2026-12-01T00:00:00Z&to=2026-12-05T00:00:00Z&interval=day" \
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>"

curl.exe -X GET "http://127.0.0.1:8000/api/v1/analytics/breakdown?by=model&sort=cost&limit=5" \
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>"

curl.exe -X GET "http://127.0.0.1:8000/api/v1/analytics/latency-distribution" \
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>"

curl.exe -X GET "http://127.0.0.1:8000/api/v1/analytics/cost-anomalies?factor=3&min_cost_usd=0.01&baseline_days=7" \
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>"
```

## Differences from the original specification
- **Demo dataset alignment (`app.cli.seed_demo`)**: Synthetic demo events cover providers `openai`, `anthropic`, and `google` plus the unpriced model `demo-unpriced-preview` under `openai` (instead of `groq`/`gemini`/`ollama`), and demo seed pricing/backfill conventions are documented in [`docs/PRICING.md`](PRICING.md).
- **Timeseries `interval` default**: When `interval` is omitted, `GET /api/v1/analytics/timeseries` defaults to `"hour"` for spans `<= 48 hours` and `"day"` otherwise, while explicit `interval=hour` is supported up to `14 days` (so 7-day frontend hourly charts pass `interval=hour` explicitly).
