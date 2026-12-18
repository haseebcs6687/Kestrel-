"""Lightweight HTTP health-check adapters for configured upstream LLM providers."""

import time
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse

import httpx

DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com"
DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434"


@dataclass(frozen=True, slots=True)
class ProbeResult:
    """Outcome of a single provider connectivity/health probe."""

    status: Literal["healthy", "degraded", "unhealthy"]
    latency_ms: int | None
    error_type: str | None = None


def _build_probe_request(
    *,
    provider_type: str,
    base_url: str | None,
    api_key: str | None,
) -> tuple[str, dict[str, str]]:
    headers: dict[str, str] = {"Accept": "application/json"}

    if provider_type == "openai_compatible":
        if not base_url:
            raise ValueError("openai_compatible provider requires a base_url")
        cleaned = base_url.rstrip("/")
        parsed = urlparse(cleaned)
        url = (
            f"{cleaned}/models"
            if parsed.path.rstrip("/").endswith("/v1")
            else f"{cleaned}/v1/models"
        )
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        return url, headers

    if provider_type == "gemini":
        cleaned = (base_url or DEFAULT_GEMINI_BASE_URL).rstrip("/")
        url = f"{cleaned}/v1beta/models"
        if api_key:
            headers["x-goog-api-key"] = api_key
        return url, headers

    if provider_type == "ollama":
        cleaned = (base_url or DEFAULT_OLLAMA_BASE_URL).rstrip("/")
        url = f"{cleaned}/api/tags"
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        return url, headers

    raise ValueError(f"Unsupported provider_type: {provider_type}")


def _ollama_has_model(response: httpx.Response, default_model: str | None) -> bool:
    if not default_model:
        return True
    try:
        payload = response.json()
    except ValueError:
        return False
    models = payload.get("models")
    if not isinstance(models, list):
        return True
    target = default_model.strip()
    for item in models:
        if not isinstance(item, dict):
            continue
        name = item.get("name")
        if not isinstance(name, str):
            continue
        if name == target or (":" not in target and name.split(":", 1)[0] == target):
            return True
    return False


def _classify_response(
    *,
    provider_type: str,
    response: httpx.Response,
    default_model: str | None,
    latency_ms: int,
) -> ProbeResult:
    code = response.status_code
    if 200 <= code < 300:
        if provider_type == "ollama" and not _ollama_has_model(response, default_model):
            return ProbeResult(
                status="degraded", latency_ms=latency_ms, error_type="model_not_found"
            )
        return ProbeResult(status="healthy", latency_ms=latency_ms, error_type=None)

    if code == 429:
        return ProbeResult(status="degraded", latency_ms=latency_ms, error_type="rate_limited")
    if code in (401, 403):
        return ProbeResult(
            status="unhealthy",
            latency_ms=latency_ms,
            error_type="authentication_error",
        )
    return ProbeResult(status="unhealthy", latency_ms=latency_ms, error_type=f"http_{code}")


def probe_provider(
    *,
    provider_type: str,
    base_url: str | None,
    default_model: str | None,
    api_key: str | None,
    timeout_seconds: float = 5.0,
    http_client: httpx.Client | None = None,
) -> ProbeResult:
    """Execute a lightweight metadata probe with strict timeout and zero secret logging."""
    try:
        url, headers = _build_probe_request(
            provider_type=provider_type,
            base_url=base_url,
            api_key=api_key,
        )
    except ValueError:
        return ProbeResult(status="unhealthy", latency_ms=None, error_type="invalid_configuration")

    started = time.monotonic()
    owns_client = http_client is None
    client = http_client or httpx.Client(timeout=timeout_seconds, follow_redirects=False)
    try:
        response = client.get(url, headers=headers, timeout=timeout_seconds)
        elapsed_ms = max(0, round((time.monotonic() - started) * 1000))
        return _classify_response(
            provider_type=provider_type,
            response=response,
            default_model=default_model,
            latency_ms=elapsed_ms,
        )
    except httpx.TimeoutException:
        elapsed_ms = max(0, round((time.monotonic() - started) * 1000))
        return ProbeResult(status="unhealthy", latency_ms=elapsed_ms, error_type="timeout")
    except httpx.HTTPError:
        elapsed_ms = max(0, round((time.monotonic() - started) * 1000))
        return ProbeResult(status="unhealthy", latency_ms=elapsed_ms, error_type="connection_error")
    finally:
        if owns_client:
            client.close()
