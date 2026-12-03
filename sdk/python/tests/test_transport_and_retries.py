"""Tests for non-blocking queue, bounded capacity, retries, 401/422/4xx handling, and flush."""

from __future__ import annotations

import json
import logging
import threading
import time

import httpx
import pytest

from kestrel_client import KestrelClient


def _make_fake_key(tag: str = "trp") -> str:
    return "kst_" + f"{tag}_" + ("z" * 24)


def test_non_blocking_background_send_and_flush() -> None:
    """track() returns in < 0.2s while transport is blocked; releasing Event lets flush succeed."""
    key = _make_fake_key("nonblock")
    gate = threading.Event()
    started = threading.Event()

    def handler(req: httpx.Request) -> httpx.Response:
        started.set()
        gate.wait(timeout=5.0)
        return httpx.Response(201, json={"status": "created", "id": 1})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, http_client=http_client, background=True)

    t0 = time.monotonic()
    with client.track("openai", "gpt-4o") as call:
        call.set_usage(10, 5)
    elapsed = time.monotonic() - t0
    assert elapsed < 0.2

    assert started.wait(timeout=2.0)
    # Flush times out returning False while transport is blocked
    assert client.flush(timeout=0.05) is False

    # Release transport and verify flush succeeds
    gate.set()
    assert client.flush(timeout=2.0) is True
    assert client.stats() == {"queued": 1, "sent": 1, "dropped": 0, "failed": 0}

    client.close()
    http_client.close()


def test_bounded_queue_drops_newest_without_raising() -> None:
    """When queue is full under stuck transport, newest events drop cleanly and stats stay valid."""
    key = _make_fake_key("bound")
    gate = threading.Event()
    started = threading.Event()

    def handler(req: httpx.Request) -> httpx.Response:
        started.set()
        gate.wait(timeout=5.0)
        return httpx.Response(201, json={"status": "created", "id": 1})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, queue_size=2, http_client=http_client, background=True)

    # First item is popped by worker and blocks inside handler
    client.record("openai", "gpt-4o", input_tokens=1, output_tokens=1, latency_ms=1)
    assert started.wait(timeout=2.0)

    # Enqueue 10 more events while queue maxsize=2
    for i in range(10):
        client.record("openai", f"gpt-{i}", input_tokens=1, output_tokens=1, latency_ms=1)

    st_before = client.stats()
    assert st_before["dropped"] >= 8
    assert st_before["queued"] + st_before["dropped"] == 11

    gate.set()
    assert client.flush(timeout=2.0) is True
    st_after = client.stats()
    assert st_after["sent"] == st_after["queued"]
    assert st_after["sent"] + st_after["dropped"] == 11

    client.close()
    http_client.close()


def test_retries_on_500_429_and_network_error_with_same_idempotency_key() -> None:
    """500->201, 429->200 duplicate, network error->201, and persistent 500 failure."""
    key = _make_fake_key("retry")
    sleep_calls: list[float] = []
    attempts: list[str] = []

    scenario_responses: list[object] = [
        httpx.Response(500),
        httpx.Response(201, json={"status": "created", "id": 1}),
        httpx.Response(429),
        httpx.Response(200, json={"status": "duplicate"}),
        httpx.ConnectError("connection reset"),
        httpx.Response(201, json={"status": "created", "id": 2}),
        httpx.Response(503),
        httpx.Response(503),
        httpx.Response(503),
    ]

    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content.decode("utf-8"))
        attempts.append(str(body["idempotency_key"]))
        nxt = scenario_responses.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        assert isinstance(nxt, httpx.Response)
        return nxt

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(
        api_key=key,
        http_client=http_client,
        background=False,
        max_retries=2,
        backoff_base=0.1,
        sleep=sleep_calls.append,
    )

    # 1. 500 -> 201 (same idempotency key!)
    client.record("openai", "m1", input_tokens=1, output_tokens=1, latency_ms=10)
    assert attempts[0] == attempts[1]
    assert client.stats()["sent"] == 1

    # 2. 429 -> 200 duplicate counts as sent
    client.record("openai", "m2", input_tokens=1, output_tokens=1, latency_ms=10)
    assert attempts[2] == attempts[3]
    assert client.stats()["sent"] == 2

    # 3. ConnectError -> 201
    client.record("openai", "m3", input_tokens=1, output_tokens=1, latency_ms=10)
    assert attempts[4] == attempts[5]
    assert client.stats()["sent"] == 3

    # 4. Persistent 503 exceeds max_retries=2 -> failed=1, no exception
    client.record("openai", "m4", input_tokens=1, output_tokens=1, latency_ms=10)
    assert attempts[6] == attempts[7] == attempts[8]
    assert client.stats() == {"queued": 4, "sent": 3, "dropped": 0, "failed": 1}
    assert len(sleep_calls) == 5

    client.close()
    http_client.close()


def test_http_401_disables_telemetry_and_logs_once(caplog: pytest.LogCaptureFixture) -> None:
    """401 logs a single warning, disables future sends, and counts subsequent calls as failed."""
    key = _make_fake_key("401")
    caplog.set_level(logging.WARNING, logger="kestrel_client")
    call_count = 0

    def handler(req: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(401, json={"detail": "Invalid API key"})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, http_client=http_client, background=False)

    client.record("openai", "m1", input_tokens=1, output_tokens=1, latency_ms=1)
    client.record("openai", "m2", input_tokens=1, output_tokens=1, latency_ms=1)
    client.record("openai", "m3", input_tokens=1, output_tokens=1, latency_ms=1)

    assert call_count == 1
    assert client.stats()["failed"] == 3
    auth_warnings = [
        r
        for r in caplog.records
        if "authentication failed, Kestrel telemetry disabled" in r.message
    ]
    assert len(auth_warnings) == 1

    client.close()
    http_client.close()


def test_http_422_and_other_4xx_dropped_with_sanitized_rate_limited_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """422 drops without retry, logs only status + loc field names (rate-limited), never payload."""
    key = _make_fake_key("422")
    caplog.set_level(logging.WARNING, logger="kestrel_client")
    attempts = 0
    secret_marker = "SECRET_422_MODEL_NAME"

    def handler(req: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts <= 2:
            return httpx.Response(
                422,
                json={"detail": [{"type": "bad", "loc": ["body", "model"], "msg": "bad"}]},
            )
        return httpx.Response(400, json={"detail": "bad request"})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, http_client=http_client, background=False)

    client.record("openai", secret_marker, input_tokens=1, output_tokens=1, latency_ms=1)
    # Second 422 within 60s -> warning suppressed by rate limiter
    client.record("openai", secret_marker, input_tokens=1, output_tokens=1, latency_ms=1)
    # 400 also dropped without retry
    client.record("openai", "gpt-4o", input_tokens=1, output_tokens=1, latency_ms=1)

    assert attempts == 3
    assert client.stats() == {"queued": 3, "sent": 0, "dropped": 0, "failed": 3}

    warn_msgs = [r.getMessage() for r in caplog.records if "Ingest rejected" in r.getMessage()]
    assert len(warn_msgs) == 1
    assert "422" in warn_msgs[0]
    assert "body.model" in warn_msgs[0]
    assert secret_marker not in caplog.text

    client.close()
    http_client.close()
