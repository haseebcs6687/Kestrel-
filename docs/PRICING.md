# Kestrel Model Pricing & Cost Computation

## Overview
Kestrel computes LLM request costs using exact workspace-scoped pricing rules (`model_prices`) without using binary floating-point arithmetic. Rates are defined per 1,000,000 tokens in USD with 8 decimal places (`NUMERIC(18, 8)`).

## Pricing Rules (`model_prices`)
- **Scope**: Rules are isolated strictly by `workspace_id`.
- **Uniqueness**: `UNIQUE (workspace_id, provider, model, effective_from)` enforces at most one rate revision per `(provider, model)` on a given calendar day; duplicate submissions return `409 Conflict` (`"A price for this model and date already exists"`).
- **Constraints**:
  - `input_per_1m_usd >= 0` and `output_per_1m_usd >= 0`.
  - `source_url` must be `http://` or `https://` (`<= 2048` characters).
  - Immutable create/list model in M11a: future rate changes add a new rule with a later `effective_from` rather than mutating or deleting historical rows.

## Resolution & Snapshot Semantics
1. **Exact Match**: Rules match `(workspace_id, provider, model)` verbatim (no wildcards).
2. **Effective Date Selection**: Both ingest (`datetime.astimezone(UTC).date()`) and SQL backfill (`(occurred_at AT TIME ZONE 'UTC')::date`) pick the single rule with maximum `effective_from <= occurred_on`. Future rules (`effective_from > occurred_on`) are ignored.
3. **Immutable Event Snapshots**: When a matching rule exists at ingest time (`POST /api/v1/ingest/events`), the event stores `input_price_per_1m_usd`, `output_price_per_1m_usd`, `estimated_cost_usd`, and `cost_basis = "list_price"`. Subsequent pricing changes do not rewrite `list_price` events.
4. **Unpriced Fallback**: Events without a matching rule store `NULL` price/cost columns and `cost_basis = "none"`.

## Cost Arithmetic & JSON Serialization
- **Formula (ADR-042)**:
  ```text
  cost_usd = ROUND_HALF_UP((input_tokens * input_per_1m_usd + output_tokens * output_per_1m_usd) / 1_000_000, 8)
  ```
- Python uses `decimal.Decimal` (`quantize(Decimal("0.00000001"), rounding=ROUND_HALF_UP)`) and SQL uses `ROUND((CAST(tokens AS NUMERIC) * rate) / CAST(1000000 AS NUMERIC), 8)`. Both produce identical values across all inputs.
- **JSON Output**: Every money field (`PriceRead.input_per_1m_usd`, `PriceRead.output_per_1m_usd`, `UsageEventRead.input_price_per_1m_usd`, `UsageEventRead.output_price_per_1m_usd`, `UsageEventRead.estimated_cost_usd`) serializes as an 8-decimal plain string (e.g. `"0.00077500"`), never as a JSON float or scientific-notation exponent string.

## Pricing Endpoints (`/api/v1/pricing`)
| Method | Path | Auth | Behavior |
|---|---|---|---|
| `GET` | `/api/v1/pricing/models` | `CurrentUser` | Paginated workspace rules (`provider ASC, model ASC, effective_from DESC`), filterable by `provider`/`model`. |
| `POST` | `/api/v1/pricing/models` | `AdminUser` | Create a pricing rule; records `pricing.model_created` audit log; `409` on duplicate `(provider, model, effective_from)`. |
| `GET` | `/api/v1/pricing/unpriced` | `CurrentUser` | Aggregates unpriced `(provider, model)` pairs (`cost_basis='none'`) over trailing `days` (default `90`, max `365`). |
| `POST` | `/api/v1/pricing/backfill` | `AdminUser` | Atomically updates up to `50,000` matching `cost_basis='none'` rows in SQL; returns `{updated, skipped, more_available}` and records `pricing.backfill` audit log. |

## Deterministic Demo Seed CLI (`app.cli.seed_demo`)
Populate synthetic demo telemetry safely against any development database (`kestrel`, `*_perf`, `*_ui`, `*_test`) when `APP_ENV=dev` and the target workspace slug starts with `demo-`:
```bash
cd backend
# Dry run (no DB writes):
uv run python -m app.cli.seed_demo --days 30 --events-per-day 100
# Execute against the dev database with explicit confirmation and strong password (>= 12 chars):
$env:KESTREL_DEMO_PASSWORD="<12+_CHAR_PASSWORD>"
uv run python -m app.cli.seed_demo --days 30 --events-per-day 100 --seed 42 --email demo@example.com --confirm
# Reset (deletes ONLY the demo- workspace leaving 0 demo rows):
uv run python -m app.cli.seed_demo --reset --confirm
```
- **Guards (ADR-043)**: Refuses non-`dev` environments (`APP_ENV != "dev"`), refuses workspace slugs not prefixed with `demo-`, requires `--confirm` to write, requires `KESTREL_DEMO_PASSWORD` >= 12 chars, restricts workspace/app/model names to `demo-` prefixes, and `--reset` deletes only the targeted `demo-` workspace. Only `app.cli.measure_analytics` retains a `*_perf` database-name guard.
- **Frontend Pricing UI (`/pricing`)**: Signed-in users view up to 100 workspace pricing rules (`"Showing the first 100 prices."` hint when truncated) and 90-day unpriced models; admins add immutable rates using pure string/`BigInt` decimal validation (`0`–`100000`, up to 8 decimals, no floats), verified `http`/`https` source URLs, UTC dates (`2000-01-01` .. UTC today + 366 days), prefill from unpriced models, and trigger `"Backfill costs"`.
- **Synthetic Demo Price Sources & Partial-Day Seeding**: Seeded demo pricing rules use the synthetic placeholder `source_url` `https://example.com/kestrel-demo-prices` (never vendor pricing pages). Event generation caps timestamps at current UTC `now` (scaling the partial current UTC day proportionally) with a ~2% baseline error rate plus a single synthetic 3-hour `google` error spike 3 days prior to `now`.

## Differences from the original specification
- **Demo dataset providers and unpriced model**: `app.cli.seed_demo` uses providers `openai`, `anthropic`, and `google` and seeds the unpriced demo model `demo-unpriced-preview` under provider `openai` (instead of `groq`/`gemini`/`ollama`).
- **Unpriced listing response fields**: `GET /api/v1/pricing/unpriced` returns `event_count`, `first_seen_at`, and `last_seen_at` for each unpriced `(provider, model)` group.
- **Backfill date-bounds parameters**: `POST /api/v1/pricing/backfill` accepts optional UTC dates `from_date` and `to_date` in addition to `provider` and `model`.
- **Pricing audit action names & no-op auditing**: The emitted audit action names are `pricing.model_created` and `pricing.backfill`, and `POST /api/v1/pricing/backfill` records a `pricing.backfill` audit log entry unconditionally even on a no-op batch (`updated = 0`).
