"""Tests for SDK configuration, disabled mode, masking, lifecycle, and log safety."""

from __future__ import annotations

import atexit
import logging
import threading
import time

import httpx
import pytest

from kestrel_client import KestrelClient


def _make_fake_key(tag: str = "unit") -> str:
    return "kst_" + f"{tag}_" + ("x" * 24)


def test_config_from_env_fallbacks(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify from_env() reads environment configuration and strips trailing slash."""
    key = _make_fake_key("env")
    monkeypatch.setenv("KESTREL_API_KEY", key)
    monkeypatch.setenv("KESTREL_BASE_URL", "https://telemetry.example.com/")
    monkeypatch.setenv("KESTREL_APP_NAME", "rag-worker")
    monkeypatch.setenv("KESTREL_ENABLED", "true")

    sent_urls: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        sent_urls.append(str(req.url))
        return httpx.Response(201, json={"status": "created", "id": 1})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(
        http_client=http_client,
        background=False,
    )
    assert client._base_url == "https://telemetry.example.com"
    client.record(
        "openai",
        "gpt-4o-mini",
        input_tokens=10,
        output_tokens=5,
        latency_ms=20,
    )
    assert sent_urls == ["https://telemetry.example.com/api/v1/ingest/events"]
    client.close()
    assert not http_client.is_closed
    http_client.close()


def test_from_env_classmethod(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify KestrelClient.from_env() builds a disabled client when key is missing."""
    monkeypatch.delenv("KESTREL_API_KEY", raising=False)
    monkeypatch.delenv("KESTREL_BASE_URL", raising=False)
    monkeypatch.delenv("KESTREL_ENABLED", raising=False)
    client = KestrelClient.from_env()
    assert client._enabled is False
    client.close()


def test_plain_http_warning_rules(caplog: pytest.LogCaptureFixture) -> None:
    """Remote plain http logs ONE warning; localhost http logs none."""
    key = _make_fake_key("http")
    caplog.set_level(logging.WARNING, logger="kestrel_client")

    # Localhost -> no warning
    c_local = KestrelClient(api_key=key, base_url="http://127.0.0.1:8000", background=False)
    c_local2 = KestrelClient(api_key=key, base_url="http://localhost:8000", background=False)
    assert len(caplog.records) == 0
    c_local.close()
    c_local2.close()

    # Remote http -> exactly one warning
    c_remote = KestrelClient(api_key=key, base_url="http://kestrel.internal:8000", background=False)
    warnings = [r for r in caplog.records if "API key would be sent unencrypted" in r.getMessage()]
    assert len(warnings) == 1
    c_remote.close()


def test_invalid_base_url_scheme_disables_without_raising(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Invalid base_url scheme does not raise and safely disables telemetry."""
    key = _make_fake_key("badurl")
    caplog.set_level(logging.WARNING, logger="kestrel_client")
    client = KestrelClient(api_key=key, base_url="ftp://invalid.example.com", background=False)
    assert client._enabled is False
    assert any("base_url" in r.getMessage() for r in caplog.records)
    with client.track("openai", "gpt-4o"):
        pass
    assert client.stats() == {"queued": 0, "sent": 0, "dropped": 0, "failed": 0}
    client.close()


@pytest.mark.parametrize("enabled_arg, key_arg", [(True, None), (True, ""), (False, "kst_abc")])
def test_disabled_mode_no_thread_no_network_single_warning(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    enabled_arg: bool,
    key_arg: str | None,
) -> None:
    """Disabled mode starts no thread, makes no HTTP calls, and logs one warning."""
    monkeypatch.delenv("KESTREL_API_KEY", raising=False)
    caplog.set_level(logging.WARNING, logger="kestrel_client")
    called = False

    def handler(req: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(201)

    before_threads = threading.active_count()
    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(
        api_key=key_arg,
        enabled=enabled_arg,
        http_client=http_client,
        background=True,
    )
    after_threads = threading.active_count()

    assert after_threads == before_threads
    assert len([r for r in caplog.records if r.name == "kestrel_client"]) == 1

    with client.track("openai", "gpt-4o") as call:
        call.set_usage(5, 5)
    client.record("openai", "gpt-4o", input_tokens=1, output_tokens=1, latency_ms=5)
    assert client.flush() is True
    assert called is False
    assert client.stats() == {"queued": 0, "sent": 0, "dropped": 0, "failed": 0}

    # Application exceptions still propagate normally when disabled
    with pytest.raises(RuntimeError, match="app failure"):
        with client.track("openai", "gpt-4o"):
            raise RuntimeError("app failure")

    client.close()
    http_client.close()


def test_masking_and_log_safety(caplog: pytest.LogCaptureFixture) -> None:
    """repr(), str(), and logs never contain the API key or prompt text."""
    key = _make_fake_key("secretmask")
    caplog.set_level(logging.DEBUG, logger="kestrel_client")

    def handler(req: httpx.Request) -> httpx.Response:
        if "reject" in req.content.decode("utf-8"):
            return httpx.Response(422, json={"detail": [{"loc": ["body", "model"]}]})
        return httpx.Response(401)

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(
        api_key=key,
        base_url="http://remote-host.example:8000",
        http_client=http_client,
        background=False,
    )

    assert key not in repr(client)
    assert key[:8] not in repr(client)
    assert key not in str(client)

    prompt_secret = "SENSITIVE_PROMPT_TEXT_NEVER_LOG"
    with client.track("openai", "gpt-4o") as call:
        call.set_estimated_usage(prompt_text=prompt_secret, completion_text="secret answer")

    client.record("openai", "reject-model", input_tokens=1, output_tokens=1, latency_ms=10)
    client.record("openai", "gpt-4o", input_tokens=1, output_tokens=1, latency_ms=10)

    all_logs = caplog.text
    assert key not in all_logs
    assert key[:8] not in all_logs
    assert prompt_secret not in all_logs
    assert "reject-model" not in all_logs
    client.close()
    http_client.close()


def test_lifecycle_context_manager_close_idempotent_and_atexit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Context manager closes idempotently; injected client stays open; atexit registered once."""
    registered: list[object] = []
    unregistered: list[object] = []
    monkeypatch.setattr(atexit, "register", lambda fn, *a, **kw: registered.append(fn) or fn)
    monkeypatch.setattr(atexit, "unregister", lambda fn: unregistered.append(fn))

    key = _make_fake_key("life")
    http_client = httpx.Client(
        transport=httpx.MockTransport(lambda _: httpx.Response(201, json={"status": "created"}))
    )

    with KestrelClient(api_key=key, http_client=http_client, background=True) as client:
        assert len(registered) == 1
        with client.track("openai", "gpt-4o") as call:
            call.set_usage(1, 2)

    # Idempotent second close
    client.close()
    assert len(unregistered) == 1
    assert client.stats()["sent"] == 1
    # Injected http_client must NOT be closed by SDK
    assert not http_client.is_closed
    http_client.close()


def test_track_timing_uses_perf_counter(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify track() measures integer millisecond latency via time.perf_counter."""
    key = _make_fake_key("timer")
    captured: list[dict[str, object]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        import json

        captured.append(json.loads(req.content.decode("utf-8")))
        return httpx.Response(201, json={"status": "created", "id": 1})

    ticks = [10.000, 10.1239]

    def fake_perf_counter() -> float:
        return ticks.pop(0) if len(ticks) > 1 else ticks[0]

    monkeypatch.setattr(time, "perf_counter", fake_perf_counter)

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    with KestrelClient(api_key=key, http_client=http_client, background=False) as client:
        with client.track("openai", "gpt-4o") as call:
            call.set_usage(5, 6)

    assert len(captured) == 1
    assert captured[0]["latency_ms"] == 123
    http_client.close()
