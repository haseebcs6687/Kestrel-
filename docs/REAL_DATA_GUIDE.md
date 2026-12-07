# Sending Real Telemetry Data to Kestrel

This guide walks through connecting an application to your local Kestrel instance (`http://127.0.0.1:5173`) and verifying live metrics and cost calculations.

## 1. Create an API Key (Admin Only)

1. Sign in as a workspace **admin** and open **Configure -> API Keys** (`/api-keys`).
2. Click **Create API key**, enter a descriptive name (for example `rag-service-local`), and submit.
3. Copy the plaintext `kst_...` key from the **Save your new API key** dialog immediately — it is shown once and never stored or retrievable afterward.
4. Store it in your application environment:

```powershell
$env:KESTREL_API_KEY = "kst_your_copied_key_here"
```

## 2. Instrument Your Application with `kestrel-client`

Install the local Python SDK package from `sdk/python/` into your app's environment:

```powershell
pip install -e D:\Projects\Kestrel\sdk\python
```

Send usage events using the SDK (zero prompt or response text ever leaves your app — only provider, model, token counts, latency, status, and optional error type):

```python
import os
from kestrel_client import KestrelClient, usage_from_openai

with KestrelClient(
    api_key=os.environ["KESTREL_API_KEY"],
    base_url="http://127.0.0.1:8000",
    app_name="my-llm-app",
) as kestrel:
    with kestrel.track(provider="openai", model="gpt-4o-mini") as span:
        # Call your LLM provider here, then attach measured token counts:
        span.set_usage(*usage_from_openai(response))
```

For manual recording or HTTP usage outside Python, see [`INGEST_API.md`](INGEST_API.md).

## 3. Configure Model Prices & Backfill Costs

1. Open **Configure -> Pricing** (`/pricing`).
2. Check **Unpriced models** — any `(provider, model)` pairs ingested without a matching list rate appear here with event counts.
3. Admins can click **Add price** directly on an unpriced row (prefilling `provider` and `model`), enter input/output USD rates per `1,000,000` tokens (exact decimal string), a reference `https://` source URL, and the UTC `effective_from` date.
4. Click **Backfill costs** to apply saved list rates to matching historical unpriced events (`cost_basis='none'`). Existing `list_price` snapshots remain immutable.

## 4. Verify on `/dashboard`

Open **Dashboard** (`/dashboard`) and click **Refresh** (or wait for the 60-second visible-tab poll). Confirm requests, tokens, estimated list-price spend, coverage percentage, latency percentiles (`p50`/`p95`/`p99`), and **Recent requests** match your app's live traffic in UTC.
