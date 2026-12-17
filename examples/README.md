# Kestrel Real-Provider Examples

Standalone `uv` project demonstrating `kestrel-client` telemetry tracking with OpenAI-compatible endpoints (such as Groq), native Ollama, and Google Gemini.

## Privacy & Safety Guarantees
- Configuration is read exclusively from process environment variables (no `.env` file loading, no hardcoded credentials).
- Prompts, completions, and API keys are **never** printed, logged, or sent to Kestrel (`KestrelClient` transmits only provider, model, token counts, latency, status, and error class name).
- Exit codes: `0` = success, `1` = provider or runtime error (including `--fail`), `2` = missing or invalid environment configuration.

## Setup

```powershell
cd examples
uv sync
```

Create a workspace API key on `/api-keys` in the Kestrel UI and set:

```powershell
$env:KESTREL_API_KEY = "<your-kestrel-api-key>"
$env:KESTREL_BASE_URL = "http://127.0.0.1:8000"
```

## 1. OpenAI-Compatible Endpoint (Groq / OpenAI / vLLM)

```powershell
$env:LLM_BASE_URL = "https://api.groq.com/openai/v1"
$env:LLM_API_KEY = "<your-provider-api-key>"
$env:LLM_MODEL = "llama-3.1-8b-instant"
$env:KESTREL_EXAMPLE_PROVIDER = "groq"

uv run python openai_compatible_chat.py
uv run python openai_compatible_chat.py --fail
```

## 2. Ollama (Native Python Client)

Ensure Ollama is running locally and your model is pulled:

```powershell
$env:OLLAMA_MODEL = "llama3.2"

uv run python ollama_native_chat.py
uv run python ollama_native_chat.py --fail
```

## 3. Google Gemini (`google-genai`)

```powershell
$env:GEMINI_API_KEY = "<your-gemini-api-key>"
$env:GEMINI_MODEL = "gemini-2.5-flash"

uv run python gemini_generate.py
uv run python gemini_generate.py --fail
```

## Offline Contract Tests

```powershell
uv run ruff check .
uv run ruff format --check .
uv run pytest -ra
```
