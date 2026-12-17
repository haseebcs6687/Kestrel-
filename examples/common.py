"""Shared configuration, CLI parsing, and fail-safe Kestrel client helpers for examples."""

from __future__ import annotations

import argparse
import os
import sys
from urllib.parse import urlsplit

import httpx
from kestrel_client import KestrelClient

EXIT_SUCCESS = 0
EXIT_RUNTIME_ERROR = 1
EXIT_CONFIG_ERROR = 2

DEFAULT_KESTREL_BASE_URL = "http://127.0.0.1:8000"
DEFAULT_EXAMPLE_PROMPT = "Reply with one concise sentence confirming telemetry check."


class ConfigError(ValueError):
    """Raised when required environment variables are missing or invalid."""


class SimulatedProviderError(RuntimeError):
    """Raised when --fail is supplied to exercise error telemetry tracking."""


def optional_env(name: str, default: str = "") -> str:
    """Read an optional environment variable stripped of surrounding whitespace."""
    raw = os.environ.get(name)
    return raw.strip() if isinstance(raw, str) and raw.strip() else default


def require_env(name: str, default: str | None = None) -> str:
    """Read a required non-empty environment variable or raise ConfigError (no value logged)."""
    raw = os.environ.get(name)
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    if default is not None and default.strip():
        return default.strip()
    raise ConfigError(f"Missing required environment variable: {name}")


def validate_http_url(url: str, env_name: str) -> str:
    """Validate an http:// or https:// base URL without logging any credentials."""
    parsed = urlsplit(url.strip())
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ConfigError(
            f"Environment variable {env_name} must be a valid http:// or https:// URL"
        )
    return url.strip().rstrip("/")


def build_base_parser(description: str) -> argparse.ArgumentParser:
    """Build shared CLI flags (--fail and --prompt) for example scripts."""
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument(
        "--fail",
        action="store_true",
        help="Simulate a provider error inside track() to record failure telemetry and exit 1.",
    )
    parser.add_argument(
        "--prompt",
        default=DEFAULT_EXAMPLE_PROMPT,
        help="Prompt sent to the provider (never logged or forwarded to Kestrel).",
    )
    return parser


def init_kestrel_client(
    *,
    default_app_name: str,
    http_client: httpx.Client | None = None,
) -> KestrelClient:
    """Initialize KestrelClient strictly from env vars without reading .env files."""
    api_key = require_env("KESTREL_API_KEY")
    base_url = validate_http_url(
        optional_env("KESTREL_BASE_URL", DEFAULT_KESTREL_BASE_URL),
        "KESTREL_BASE_URL",
    )
    app_name = optional_env("KESTREL_APP_NAME", default_app_name)
    return KestrelClient(
        api_key=api_key,
        base_url=base_url,
        app_name=app_name,
        http_client=http_client,
    )


def flush_safely(client: KestrelClient) -> dict[str, int]:
    """Flush queued telemetry events and close client safely without masking CLI exit codes."""
    try:
        client.flush(timeout_s=5.0)
    except Exception:  # noqa: S110
        pass
    stats = client.stats()
    try:
        client.close()
    except Exception:  # noqa: S110
        pass
    return stats


def print_safe_config_error(exc: ConfigError) -> None:
    """Print configuration failure notice to stderr without leaking secrets."""
    print(f"Configuration error: {exc}", file=sys.stderr)
