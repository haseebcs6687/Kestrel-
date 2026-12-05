# Kestrel Telemetry Ingest API Contract

## Authentication
Send a workspace API key in the `X-API-Key` HTTP header:
```text
X-API-Key: kst_<YOUR_WORKSPACE_API_KEY>
```
- The target workspace is derived exclusively from the API key (never from the request body).
- JWT bearer tokens are rejected on ingest endpoints; API keys are rejected on dashboard/JWT endpoints.
- Invalid, missing, malformed, or revoked keys return `401 {"detail": "Invalid API key"}` with `WWW-Authenticate: ApiKey`.

## Endpoint
`POST /api/v1/ingest/events`

### Request Body Schema (`extra="forbid"`)
| Field | Type | Required | Constraints & Rules |
|---|---|---|---|
| `occurred_at` | string (ISO 8601) | Yes | Timezone-aware UTC/offset; within 30 days past and 5 min future |
| `app_name` | string | Yes | Trimmed; 1..120 characters |
| `provider` | string | Yes | Lowercase `^[a-z0-9][a-z0-9._-]*$`; 1..64 characters |
| `model` | string | Yes | Trimmed; 1..128 characters; no control characters |
| `input_tokens` | integer | Yes | `0..10_000_000` |
| `output_tokens` | integer | Yes | `0..10_000_000` |
| `total_tokens` | integer | No | If provided, must equal `input_tokens + output_tokens` |
| `token_source` | string | Yes | `"measured"` or `"estimated"` |
| `latency_ms` | integer | Yes | `0..3_600_000` |
| `status` | string | Yes | `"success"` or `"error"` |
| `error_type` | string | No | Allowed only if `status == "error"`; `^[A-Za-z0-9._-]{1,64}$` |
| `idempotency_key` | string | No | 1..128 characters; `^[A-Za-z0-9._:-]+$` |

### Example Request
```bash
curl.exe -X POST https://<KESTREL_HOST>/api/v1/ingest/events ^
  -H "X-API-Key: kst_<YOUR_API_KEY>" ^
  -H "Content-Type: application/json" ^
  -d "{\"occurred_at\":\"2026-12-03T12:00:00Z\",\"app_name\":\"rag-bot\",\"provider\":\"openai\",\"model\":\"gpt-4o-mini\",\"input_tokens\":150,\"output_tokens\":45,\"token_source\":\"measured\",\"latency_ms\":310,\"status\":\"success\",\"idempotency_key\":\"req-123\"}"
```

## Response Codes
- **`201 Created`**: `{"status": "created", "id": <event_id>}` — New event persisted.
- **`200 OK`**: `{"status": "duplicate"}` — Idempotency conflict; first write wins, payload ignored.
- **`401 Unauthorized`**: `{"detail": "Invalid API key"}` — Missing, malformed, unknown, or revoked key.
- **`422 Unprocessable Entity`**: Schema or constraint violation (nothing is stored).

## Idempotency Rules (ADR-033)
- Scoped per `(workspace_id, idempotency_key)` when `idempotency_key` is non-null.
- Enforced via PostgreSQL partial unique index + `INSERT ... ON CONFLICT DO NOTHING`.
- **First write wins**: repeated requests with the same key return `200 duplicate` without modifying the original row. Events without `idempotency_key` create distinct rows.

## Privacy & Trust Model (ADR-008)
- **Zero Prompt/Response Storage**: `prompt`, `response`, `messages`, `content`, or unknown fields trigger immediate `422` rejection; nothing is written to disk.
- **Untrusted Client Telemetry & Server-Side Pricing (ADR-042)**: Token counts, latency, and `occurred_at` are client-reported and untrusted. When an effective `model_prices` rule covers `(workspace_id, provider, model)` on `occurred_at`'s UTC calendar date, ingest snapshots `input_price_per_1m_usd`, `output_price_per_1m_usd`, `estimated_cost_usd`, and sets `cost_basis = "list_price"`; otherwise pricing/cost columns remain `NULL` (`cost_basis = "none"`) until backfilled via `POST /api/v1/pricing/backfill`. See [`PRICING.md`](PRICING.md).

## Client SDK
Python applications should prefer the official non-blocking, fail-safe `kestrel-client` SDK rather than calling `/api/v1/ingest/events` directly; see [`sdk/python/README.md`](../sdk/python/README.md).
