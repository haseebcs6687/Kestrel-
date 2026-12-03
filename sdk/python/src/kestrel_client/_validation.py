"""Input validation, normalization, and payload construction for Kestrel SDK."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

MAX_PROVIDER_LEN = 64
MAX_MODEL_LEN = 128
MAX_APP_NAME_LEN = 120
MAX_TOKENS = 10_000_000
MAX_LATENCY_MS = 3_600_000
MAX_ERROR_TYPE_LEN = 64

_PROVIDER_CHAR_RE = re.compile(r"[^a-z0-9._-]")
_PROVIDER_VALID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
_ERROR_TYPE_CHAR_RE = re.compile(r"[^A-Za-z0-9._-]")
_ERROR_TYPE_VALID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_LOCALHOST_NAMES = frozenset({"127.0.0.1", "localhost", "::1"})
_VALID_TOKEN_SOURCES = frozenset({"measured", "estimated"})
_VALID_STATUSES = frozenset({"success", "error"})


def validate_base_url(raw_url: str) -> tuple[str, bool, bool]:
    """Validate and normalize Kestrel base_url.

    Returns (normalized_url, is_valid, is_remote_plain_http).
    """
    stripped = raw_url.strip().rstrip("/")
    if not stripped:
        return "", False, False
    parsed = urlparse(stripped)
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https") or not parsed.netloc or not parsed.hostname:
        return "", False, False
    is_remote_http = scheme == "http" and parsed.hostname.lower() not in _LOCALHOST_NAMES
    return stripped, True, is_remote_http


def _strip_control_chars(text: str) -> str:
    return "".join(ch for ch in text if ord(ch) >= 32 and ord(ch) != 127)


def normalize_provider(raw: Any) -> str | None:
    """Normalize provider identifier to lowercase ^[a-z0-9][a-z0-9._-]{0,63}$."""
    if not isinstance(raw, str):
        return None
    cleaned = _PROVIDER_CHAR_RE.sub("-", _strip_control_chars(raw).strip().lower())[
        :MAX_PROVIDER_LEN
    ]
    if not _PROVIDER_VALID_RE.fullmatch(cleaned):
        return None
    return cleaned


def normalize_model(raw: Any) -> str | None:
    """Strip whitespace and control chars from model identifier (max 128)."""
    if not isinstance(raw, str):
        return None
    cleaned = _strip_control_chars(raw).strip()[:MAX_MODEL_LEN]
    return cleaned if cleaned else None


def normalize_app_name(raw: Any, default_app_name: str | None) -> str:
    """Resolve app_name from call value, client default, or fallback 'unknown-app'."""
    for candidate in (raw, default_app_name):
        if isinstance(candidate, str):
            cleaned = _strip_control_chars(candidate).strip()[:MAX_APP_NAME_LEN]
            if cleaned:
                return cleaned
    return "unknown-app"


def sanitize_error_type(raw: Any) -> str | None:
    """Sanitize error_type to ^[A-Za-z0-9._-]{1,64}$ (class name only, never message text)."""
    if not isinstance(raw, str):
        return None
    cleaned = _ERROR_TYPE_CHAR_RE.sub("_", raw.strip())[:MAX_ERROR_TYPE_LEN]
    if not _ERROR_TYPE_VALID_RE.fullmatch(cleaned):
        return None
    return cleaned


def _is_valid_bounded_int(value: Any, maximum: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= maximum


def build_event_payload(
    *,
    provider: Any,
    model: Any,
    input_tokens: Any,
    output_tokens: Any,
    latency_ms: Any,
    status: Any,
    token_source: Any,
    error_type: Any = None,
    occurred_at: datetime | None = None,
    app_name: Any = None,
    default_app_name: str | None = None,
) -> dict[str, Any] | None:
    """Normalize and validate event parameters, returning an ingest JSON dict or None."""
    norm_provider = normalize_provider(provider)
    norm_model = normalize_model(model)
    if norm_provider is None or norm_model is None:
        return None

    if not (
        _is_valid_bounded_int(input_tokens, MAX_TOKENS)
        and _is_valid_bounded_int(output_tokens, MAX_TOKENS)
        and _is_valid_bounded_int(latency_ms, MAX_LATENCY_MS)
    ):
        return None

    if status not in _VALID_STATUSES or token_source not in _VALID_TOKEN_SOURCES:
        return None

    if occurred_at is None:
        ts = datetime.now(timezone.utc)
    elif isinstance(occurred_at, datetime):
        if occurred_at.tzinfo is None or occurred_at.utcoffset() is None:
            ts = occurred_at.replace(tzinfo=timezone.utc)
        else:
            ts = occurred_at.astimezone(timezone.utc)
    else:
        return None

    payload: dict[str, Any] = {
        "occurred_at": ts.isoformat(),
        "app_name": normalize_app_name(app_name, default_app_name),
        "provider": norm_provider,
        "model": norm_model,
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "token_source": token_source,
        "latency_ms": latency_ms,
        "status": status,
        "idempotency_key": uuid.uuid4().hex,
    }

    if status == "error":
        sanitized_err = sanitize_error_type(error_type) or "Error"
        payload["error_type"] = sanitized_err

    return payload
