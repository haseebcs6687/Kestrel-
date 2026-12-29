"""Tests for payload shape, track(), normalization, usage extractors, and estimator."""

from __future__ import annotations

import json
import re
from datetime import datetime
from types import SimpleNamespace

import httpx
import pytest

from kestrel_client import (
    KestrelClient,
    estimate_tokens,
    usage_from_gemini,
    usage_from_ollama,
    usage_from_openai,
)


def _make_fake_key(tag: str = "trk") -> str:
    return "kst_" + f"{tag}_" + ("y" * 24)


def test_payload_exact_keys_headers_and_trailing_slash() -> None:
    """Verify exact payload schema, X-API-Key header, URL path, and unique idempotency keys."""
    key = _make_fake_key("pay")
    requests: list[httpx.Request] = []
    bodies: list[dict[str, object]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        requests.append(req)
        bodies.append(json.loads(req.content.decode("utf-8")))
        return httpx.Response(201, json={"status": "created", "id": len(bodies)})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(
        api_key=key,
        base_url="https://api.kestrel.test///",
        app_name="default-app",
        http_client=http_client,
        background=False,
    )

    with client.track("openai", "gpt-4o") as call:
        call.set_usage(10, 20)

    with client.track("openai", "gpt-4o", app_name="override-app") as call:
        call.set_usage(3, 4)

    assert len(requests) == 2
    assert requests[0].headers.get("x-api-key") == key
    assert str(requests[0].url) == "https://api.kestrel.test/api/v1/ingest/events"

    expected_keys = {
        "occurred_at",
        "app_name",
        "provider",
        "model",
        "input_tokens",
        "output_tokens",
        "token_source",
        "latency_ms",
        "status",
        "idempotency_key",
    }
    assert set(bodies[0].keys()) == expected_keys
    assert "total_tokens" not in bodies[0]
    assert "workspace_id" not in bodies[0]
    assert "error_type" not in bodies[0]
    assert bodies[0]["app_name"] == "default-app"
    assert bodies[1]["app_name"] == "override-app"
    assert bodies[0]["idempotency_key"] != bodies[1]["idempotency_key"]

    parsed_ts = datetime.fromisoformat(str(bodies[0]["occurred_at"]))
    assert parsed_ts.tzinfo is not None

    client.close()
    http_client.close()


def test_track_exception_captures_class_name_sanitizes_hostile_name_and_reraises() -> None:
    """Exceptions inside track() record error_type only (never message) and re-raise."""
    key = _make_fake_key("exc")
    bodies: list[dict[str, object]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(req.content.decode("utf-8")))
        return httpx.Response(201, json={"status": "created", "id": len(bodies)})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, http_client=http_client, background=False)

    secret_msg = "DB connection string failed for user supersecret!"
    with pytest.raises(ValueError, match="DB connection"):
        with client.track("groq", "llama-3.1-8b"):
            raise ValueError(secret_msg)

    assert len(bodies) == 1
    assert bodies[0]["status"] == "error"
    assert bodies[0]["error_type"] == "ValueError"
    assert secret_msg not in json.dumps(bodies[0])
    assert bodies[0]["input_tokens"] == 0
    assert bodies[0]["output_tokens"] == 0
    assert bodies[0]["token_source"] == "estimated"

    # Hostile dynamic exception class name gets sanitized to ^[A-Za-z0-9._-]{1,64}$
    hostile_cls = type("Hostile Error!@# " + ("Z" * 80), (Exception,), {})
    with pytest.raises(hostile_cls):
        with client.track("openai", "gpt-4o"):
            raise hostile_cls("sensitive details")

    assert len(bodies) == 2
    err_type = str(bodies[1]["error_type"])
    assert re.fullmatch(r"^[A-Za-z0-9._-]{1,64}$", err_type)
    assert "sensitive details" not in json.dumps(bodies[1])

    client.close()
    http_client.close()


def test_estimated_usage_does_not_store_or_send_text() -> None:
    """set_estimated_usage uses max(1, len//4) and never retains or sends prompt/completion text."""
    key = _make_fake_key("est")
    bodies: list[dict[str, object]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(req.content.decode("utf-8")))
        return httpx.Response(201, json={"status": "created", "id": len(bodies)})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, http_client=http_client, background=False)

    prompt = "TOP_SECRET_USER_PROMPT_VALUE"
    completion = "TOP_SECRET_COMPLETION_VALUE"

    with client.track("openai", "gpt-4o") as call:
        call.set_estimated_usage(prompt_text=prompt, completion_text=completion)
        # Call object must never retain prompt/completion strings
        for slot in call.__slots__:
            val = getattr(call, slot)
            assert prompt not in str(val)
            assert completion not in str(val)

    # Edge cases: empty / short strings -> max(1, len//4) for non-empty, 0 for empty
    assert estimate_tokens(None) == 0
    assert estimate_tokens("") == 0
    assert estimate_tokens("hi") == 1
    assert estimate_tokens("a" * 20) == 5

    raw_sent = json.dumps(bodies[0])
    assert prompt not in raw_sent
    assert completion not in raw_sent
    assert bodies[0]["input_tokens"] == len(prompt) // 4
    assert bodies[0]["output_tokens"] == len(completion) // 4
    assert bodies[0]["token_source"] == "estimated"

    client.close()
    http_client.close()


def test_normalization_edge_cases_and_invalid_event_dropped() -> None:
    """Verify provider/model/app_name normalization and safe drop of invalid events."""
    key = _make_fake_key("norm")
    bodies: list[dict[str, object]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(req.content.decode("utf-8")))
        return httpx.Response(201, json={"status": "created", "id": len(bodies)})

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = KestrelClient(api_key=key, http_client=http_client, background=False)

    # Valid normalization
    client.record(
        "  OpenAI/Compat! ",
        "  gpt-4o\x00-\nmini  ",
        input_tokens=1,
        output_tokens=2,
        latency_ms=3,
        app_name="   ",
    )
    assert len(bodies) == 1
    assert bodies[0]["provider"] == "openai-compat-"
    assert bodies[0]["model"] == "gpt-4o-mini"
    assert bodies[0]["app_name"] == "unknown-app"

    # Oversized strings truncated safely
    client.record(
        "p" * 80,
        "m" * 200,
        input_tokens=0,
        output_tokens=0,
        latency_ms=0,
        app_name="a" * 150,
    )
    assert len(bodies) == 2
    assert len(str(bodies[1]["provider"])) == 64
    assert len(str(bodies[1]["model"])) == 128
    assert len(str(bodies[1]["app_name"])) == 120

    # Invalid events dropped without raising and counted in failed
    client.record("---", "gpt-4o", input_tokens=1, output_tokens=1, latency_ms=1)  # bad provider
    client.record("openai", "\x00\n", input_tokens=1, output_tokens=1, latency_ms=1)  # empty model
    client.record("openai", "gpt-4o", input_tokens=-1, output_tokens=1, latency_ms=1)  # neg tokens
    client.record("openai", "gpt-4o", input_tokens=True, output_tokens=1, latency_ms=1)  # bool
    client.record("openai", "gpt-4o", input_tokens=1, output_tokens=1, latency_ms=3_600_001)

    assert len(bodies) == 2
    assert client.stats()["failed"] == 5

    client.close()
    http_client.close()


def test_usage_extractors_dict_and_object_fakes() -> None:
    """Verify usage extractors for OpenAI, Ollama, and Gemini with dicts, objects, and missing."""
    # OpenAI
    assert usage_from_openai({"usage": {"prompt_tokens": 11, "completion_tokens": 22}}) == (11, 22)
    assert usage_from_openai(
        SimpleNamespace(usage=SimpleNamespace(prompt_tokens=33, completion_tokens=44))
    ) == (33, 44)
    assert usage_from_openai({}) is None
    assert usage_from_openai(SimpleNamespace(usage=None)) is None
    assert usage_from_openai({"usage": {"prompt_tokens": 10}}) is None

    # Ollama
    assert usage_from_ollama({"prompt_eval_count": 50, "eval_count": 15}) == (50, 15)
    assert usage_from_ollama(SimpleNamespace(prompt_eval_count=60, eval_count=20)) == (60, 20)
    assert usage_from_ollama({"prompt_eval_count": 50}) is None
    assert usage_from_ollama(None) is None

    # Gemini (snake_case SDK objects & REST camelCase JSON dicts)
    assert usage_from_gemini(
        {"usage_metadata": {"prompt_token_count": 100, "candidates_token_count": 40}}
    ) == (100, 40)
    assert usage_from_gemini(
        {"usageMetadata": {"promptTokenCount": 9, "candidatesTokenCount": 8}}
    ) == (9, 8)
    assert usage_from_gemini(
        SimpleNamespace(
            usage_metadata=SimpleNamespace(prompt_token_count=12, candidates_token_count=None)
        )
    ) == (12, 0)
    # Thinking tokens are billed as output, including when no visible answer was produced
    thinking = {"prompt_token_count": 100, "candidates_token_count": 40, "thoughts_token_count": 60}
    assert usage_from_gemini({"usage_metadata": thinking}) == (100, 100)
    assert usage_from_gemini(
        {"usageMetadata": {"promptTokenCount": 9, "thoughtsTokenCount": 5}}
    ) == (9, 5)
    assert usage_from_gemini({"usage_metadata": {"candidates_token_count": 40}}) is None
    assert usage_from_gemini({"usageMetadata": {"candidatesTokenCount": 8}}) is None
    assert usage_from_gemini(SimpleNamespace()) is None
