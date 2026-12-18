"""Low-cardinality Prometheus operational metrics for Kestrel API and worker (ADR-053)."""

import re

from prometheus_client import CollectorRegistry, Counter, Histogram

KESTREL_REGISTRY = CollectorRegistry()

_ALLOWED_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"})
_PROVIDER_LABEL_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")

HTTP_REQUESTS_TOTAL = Counter(
    "kestrel_http_requests_total",
    "Total HTTP requests processed by Kestrel API.",
    ["method", "path_template", "status_code"],
    registry=KESTREL_REGISTRY,
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "kestrel_http_request_duration_seconds",
    "HTTP request duration in seconds by method and normalized route template.",
    ["method", "path_template"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
    registry=KESTREL_REGISTRY,
)

INGEST_EVENTS_TOTAL = Counter(
    "kestrel_ingest_events_total",
    "Total telemetry ingestion events processed by status and provider.",
    ["status", "provider"],
    registry=KESTREL_REGISTRY,
)

PROVIDER_HEALTH_CHECKS_TOTAL = Counter(
    "kestrel_provider_health_checks_total",
    "Total upstream provider health checks recorded by provider type and status.",
    ["provider_type", "status"],
    registry=KESTREL_REGISTRY,
)

ALERTS_EVALUATED_TOTAL = Counter(
    "kestrel_alerts_evaluated_total",
    "Total alert rule evaluations by deterministic transition outcome.",
    ["result"],
    registry=KESTREL_REGISTRY,
)


def normalize_http_method(method: str) -> str:
    """Clamp HTTP method label to known REST methods to avoid cardinality spikes."""
    upper = method.upper()
    return upper if upper in _ALLOWED_METHODS else "OTHER"


def normalize_provider_label(provider: str) -> str:
    """Normalize provider identifier to a bounded lowercase Prometheus label."""
    cleaned = provider.strip().lower()
    if _PROVIDER_LABEL_RE.match(cleaned):
        return cleaned
    return "other"


def record_http_request(
    *,
    method: str,
    path_template: str,
    status_code: int,
    duration_seconds: float,
) -> None:
    """Increment request counter and observe latency histogram with bounded labels."""
    norm_method = normalize_http_method(method)
    HTTP_REQUESTS_TOTAL.labels(
        method=norm_method,
        path_template=path_template,
        status_code=str(status_code),
    ).inc()
    HTTP_REQUEST_DURATION_SECONDS.labels(
        method=norm_method,
        path_template=path_template,
    ).observe(max(0.0, duration_seconds))


def record_ingest_event(*, status: str, provider: str) -> None:
    """Increment ingestion counter for success, error, or duplicate events."""
    norm_status = status if status in ("success", "error", "duplicate") else "other"
    INGEST_EVENTS_TOTAL.labels(
        status=norm_status,
        provider=normalize_provider_label(provider),
    ).inc()


def record_provider_health_check(*, provider_type: str, status: str) -> None:
    """Increment provider health probe counter."""
    norm_type = (
        provider_type if provider_type in ("openai_compatible", "gemini", "ollama") else "other"
    )
    norm_status = status if status in ("healthy", "degraded", "unhealthy") else "other"
    PROVIDER_HEALTH_CHECKS_TOTAL.labels(
        provider_type=norm_type,
        status=norm_status,
    ).inc()


def record_alert_evaluation(*, result: str) -> None:
    """Increment alert evaluation counter by deterministic transition outcome."""
    norm_result = result if result in ("fire", "keep_firing", "resolve", "noop") else "other"
    ALERTS_EVALUATED_TOTAL.labels(result=norm_result).inc()
