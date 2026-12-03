# kestrel-client

Fail-safe, non-blocking Python telemetry client SDK for **Kestrel AI Control Center**.

## Installation

Install directly from the repository path:
```bash
# Using uv
uv add --editable ./sdk/python

# Using pip
pip install -e ./sdk/python
```

## Configuration

| Environment Variable | Default | Description |
|---|---|---|
| `KESTREL_API_KEY` | *(none)* | Workspace API key (`kst_...`). If unset, telemetry is disabled cleanly. |
| `KESTREL_BASE_URL` | `http://127.0.0.1:8000` | Kestrel API server URL (`http://` or `https://` only). |
| `KESTREL_APP_NAME` | `unknown-app` | Default `app_name` attached to emitted events. |
| `KESTREL_ENABLED` | `true` | Set `false`/`0`/`off` to disable all tracking and threads. |

## Privacy & Failure Guarantees

- **Zero Prompt/Response Transmission**: Prompt text and completion outputs are **never** retained or transmitted. Local estimation (`set_estimated_usage`) computes `max(1, len(text) // 4)` in memory, discards the strings immediately, and marks `token_source="estimated"`.
- **Fail-Safe & Non-Blocking**: `track()` and `record()` never raise telemetry errors into your application and never block your hot path (`queue_size=1000` drops newest when full).
- **Safe Retries & Auth Shutdown**: Network errors, HTTP 429, and 5xx responses retry with exponential backoff + jitter reusing the same `idempotency_key`. HTTP 401 logs once and disables further sending; plain HTTP to remote hosts logs one unencrypted-key warning.

## Usage Examples

### 1. OpenAI-Compatible Clients (OpenAI, Groq, Ollama `/v1`)
```python
from openai import OpenAI
from kestrel_client import KestrelClient, usage_from_openai

kestrel = KestrelClient.from_env()
llm = OpenAI()  # or base_url for Groq / Ollama /v1

with kestrel.track("groq", "llama-3.1-8b-instant", app_name="rag-api") as call:
    resp = llm.chat.completions.create(model="llama-3.1-8b-instant", messages=[...])
    if usage := usage_from_openai(resp):
        call.set_usage(*usage)
```

### 2. Native Ollama Client
```python
import ollama
from kestrel_client import KestrelClient, usage_from_ollama

kestrel = KestrelClient.from_env()
with kestrel.track("ollama", "llama3.2", app_name="local-rag") as call:
    resp = ollama.chat(model="llama3.2", messages=[...])
    if usage := usage_from_ollama(resp):
        call.set_usage(*usage)
```

### 3. Google Gemini (`google-genai`)
```python
from google import genai
from kestrel_client import KestrelClient, usage_from_gemini

kestrel = KestrelClient.from_env()
client = genai.Client()

with kestrel.track("gemini", "gemini-2.5-flash", app_name="assistant") as call:
    resp = client.models.generate_content(model="gemini-2.5-flash", contents="...")
    if usage := usage_from_gemini(resp):
        call.set_usage(*usage)
```

### 4. Exception Tracking & Local Estimation
```python
with kestrel.track("openai", "gpt-4o-mini") as call:
    # If this raises, Kestrel records status="error", sanitized error_type (class name),
    # and re-raises the original exception unchanged.
    answer = run_llm_call(prompt)
    call.set_estimated_usage(prompt_text=prompt, completion_text=answer)
```

### 5. Manual Recording
```python
kestrel.record(
    "openai",
    "gpt-4o",
    input_tokens=150,
    output_tokens=45,
    latency_ms=320,
    status="success",
)
kestrel.close()
```

## Limitations

- Synchronous client only (no `async` interface yet).
- Single-event dispatch (no batch endpoint yet).
- Local estimator uses a rough `len(text) // 4` heuristic (`token_source="estimated"`).
- Usage extractors are verified against provider docs and not yet verified against live third-party client libraries (scheduled for Milestone 9b).
- When Kestrel is unreachable, process exit can be delayed by up to the 5-second shutdown budget.
- In-memory queue drops newest events if saturated and loses buffered events on abrupt `SIGKILL`/crash.
