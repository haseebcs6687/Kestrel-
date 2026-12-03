"""KestrelClient public entrypoint for fail-safe, non-blocking LLM telemetry."""

from __future__ import annotations

import atexit
import logging
import os
import time
import weakref
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any

import httpx

from kestrel_client._validation import (
    build_event_payload,
    sanitize_error_type,
    validate_base_url,
)
from kestrel_client.tracking import Call
from kestrel_client.transport import Transport

logger = logging.getLogger("kestrel_client")

DEFAULT_BASE_URL = "http://127.0.0.1:8000"
_FALSE_VALUES = frozenset({"0", "false", "no", "off"})


def _parse_bool_env(raw: str | None) -> bool:
    if raw is None:
        return True
    return raw.strip().lower() not in _FALSE_VALUES


class KestrelClient:
    """Fail-safe client for sending LLM usage telemetry to Kestrel."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        app_name: str | None = None,
        enabled: bool | None = None,
        queue_size: int = 1000,
        background: bool = True,
        http_client: httpx.Client | None = None,
        max_retries: int = 3,
        backoff_base: float = 0.5,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        resolved_key = api_key if api_key is not None else os.environ.get("KESTREL_API_KEY")
        resolved_url = (
            base_url
            if base_url is not None
            else (os.environ.get("KESTREL_BASE_URL") or DEFAULT_BASE_URL)
        )
        self._app_name = app_name if app_name is not None else os.environ.get("KESTREL_APP_NAME")
        resolved_enabled = (
            enabled if enabled is not None else _parse_bool_env(os.environ.get("KESTREL_ENABLED"))
        )

        self._api_key = resolved_key.strip() if isinstance(resolved_key, str) else ""
        norm_url, url_valid, is_remote_http = validate_base_url(str(resolved_url))
        self._base_url = norm_url or DEFAULT_BASE_URL

        self._transport: Transport | None = None
        self._atexit_fn: Callable[[], None] | None = None

        if not resolved_enabled or not self._api_key:
            self._enabled = False
            logger.warning("Kestrel telemetry disabled (missing API key or disabled via config)")
            return

        if not url_valid:
            self._enabled = False
            logger.warning("Invalid Kestrel base_url scheme; Kestrel telemetry disabled")
            return

        if is_remote_http:
            logger.warning("API key would be sent unencrypted")

        self._enabled = True
        self._transport = Transport(
            api_key=self._api_key,
            base_url=self._base_url,
            queue_size=queue_size,
            background=background,
            http_client=http_client,
            max_retries=max_retries,
            backoff_base=backoff_base,
            sleep=sleep,
        )
        client_ref = weakref.ref(self)

        def _on_exit() -> None:
            client = client_ref()
            if client is not None:
                client.close()

        atexit.register(_on_exit)
        self._atexit_fn = _on_exit

    @classmethod
    def from_env(cls) -> KestrelClient:
        """Instantiate a KestrelClient strictly from environment variables."""
        return cls()

    def __repr__(self) -> str:
        return (
            f"KestrelClient(base_url={self._base_url!r}, "
            f"app_name={self._app_name!r}, enabled={self._enabled}, api_key='[REDACTED]')"
        )

    def __str__(self) -> str:
        return repr(self)

    def __enter__(self) -> KestrelClient:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    @contextmanager
    def track(
        self,
        provider: str,
        model: str,
        app_name: str | None = None,
    ) -> Iterator[Call]:
        """Track an LLM call block, recording latency, tokens, and sanitized error classes."""
        call = Call()
        if not self._enabled:
            yield call
            return

        occurred_at = datetime.now(timezone.utc)
        start = time.perf_counter()
        status = "success"
        error_type: str | None = None
        try:
            yield call
        except BaseException as exc:
            status = "error"
            error_type = sanitize_error_type(type(exc).__name__) or "Error"
            raise
        finally:
            try:
                latency_ms = max(0, int((time.perf_counter() - start) * 1000))
                if call._usage_set:
                    in_tok = call._input_tokens
                    out_tok = call._output_tokens
                    src = call._token_source
                else:
                    in_tok = 0
                    out_tok = 0
                    src = "estimated"

                self._enqueue_event(
                    provider=provider,
                    model=model,
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    latency_ms=latency_ms,
                    status=status,
                    token_source=src,
                    error_type=error_type,
                    occurred_at=occurred_at,
                    app_name=app_name,
                )
            except Exception as exc:
                logger.debug("Telemetry tracking failed safely: %s", type(exc).__name__)

    def record(
        self,
        provider: str,
        model: str,
        *,
        input_tokens: int,
        output_tokens: int,
        latency_ms: int,
        status: str = "success",
        error_type: str | None = None,
        token_source: str = "measured",  # noqa: S107
        occurred_at: datetime | None = None,
        app_name: str | None = None,
    ) -> None:
        """Manually enqueue one telemetry event without blocking or raising."""
        if not self._enabled:
            return
        try:
            self._enqueue_event(
                provider=provider,
                model=model,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                latency_ms=latency_ms,
                status=status,
                token_source=token_source,
                error_type=error_type,
                occurred_at=occurred_at,
                app_name=app_name,
            )
        except Exception as exc:
            logger.debug("Telemetry record failed safely: %s", type(exc).__name__)

    def flush(self, timeout: float = 5.0) -> bool:
        """Wait up to timeout seconds for buffered events to drain."""
        if not self._enabled or self._transport is None:
            return True
        return self._transport.flush(timeout=timeout)

    def close(self) -> None:
        """Idempotently flush buffered events and stop the background sender."""
        if self._atexit_fn is not None:
            try:
                atexit.unregister(self._atexit_fn)
            except Exception:  # noqa: S110
                pass
            self._atexit_fn = None
        if self._transport is not None:
            self._transport.close()

    def stats(self) -> dict[str, int]:
        """Return current queued, sent, dropped, and failed counters."""
        if self._transport is None:
            return {"queued": 0, "sent": 0, "dropped": 0, "failed": 0}
        return self._transport.stats()

    def _enqueue_event(
        self,
        *,
        provider: Any,
        model: Any,
        input_tokens: Any,
        output_tokens: Any,
        latency_ms: Any,
        status: Any,
        token_source: Any,
        error_type: Any,
        occurred_at: datetime | None,
        app_name: Any,
    ) -> None:
        if self._transport is None:
            return
        payload = build_event_payload(
            provider=provider,
            model=model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            latency_ms=latency_ms,
            status=status,
            token_source=token_source,
            error_type=error_type,
            occurred_at=occurred_at,
            app_name=app_name,
            default_app_name=self._app_name,
        )
        if payload is None:
            self._transport.increment_failed()
            logger.warning("Dropped invalid telemetry event during normalization")
            return
        self._transport.enqueue(payload)
