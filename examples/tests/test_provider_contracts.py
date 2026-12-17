"""Offline contract tests using real openai, ollama, and google-genai response objects."""

from __future__ import annotations

import json
from typing import Any

import httpx
import ollama
import pytest
from google.genai import types as genai_types
from kestrel_client import usage_from_gemini, usage_from_ollama, usage_from_openai
from openai.types.chat import ChatCompletion
from openai.types.chat.chat_completion import Choice
from openai.types.chat.chat_completion_message import ChatCompletionMessage
from openai.types.completion_usage import CompletionUsage

import gemini_generate
import ollama_native_chat
import openai_compatible_chat
from common import EXIT_CONFIG_ERROR, EXIT_RUNTIME_ERROR, EXIT_SUCCESS

SENTINEL_PROMPT = "SENSITIVE_PROMPT_NEVER_IN_TELEMETRY_XYZ"
SENTINEL_REPLY = "SENSITIVE_COMPLETION_NEVER_IN_TELEMETRY_ABC"


def _make_fake_kestrel_key() -> str:
    return "kst_" + "test0000" * 3


def _capture_transport() -> tuple[list[dict[str, Any]], httpx.Client]:
    captured: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/ingest/events":
            captured.append(json.loads(request.content.decode("utf-8")))
            return httpx.Response(201, json={"status": "ingested"})
        return httpx.Response(404, json={"detail": "not found"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    return captured, client


def _build_real_openai_response(*, with_usage: bool = True) -> ChatCompletion:
    return ChatCompletion(
        id="chatcmpl-test-1",
        created=1_765_000_000,
        model="llama-3.1-8b-instant",
        object="chat.completion",
        choices=[
            Choice(
                finish_reason="stop",
                index=0,
                message=ChatCompletionMessage(role="assistant", content=SENTINEL_REPLY),
            )
        ],
        usage=(
            CompletionUsage(prompt_tokens=42, completion_tokens=18, total_tokens=60)
            if with_usage
            else None
        ),
    )


def _build_real_ollama_response(*, with_usage: bool = True) -> ollama.ChatResponse:
    return ollama.ChatResponse(
        model="llama3.2",
        created_at="2026-12-17T00:00:00Z",
        done=True,
        done_reason="stop",
        message=ollama.Message(role="assistant", content=SENTINEL_REPLY),
        prompt_eval_count=64 if with_usage else None,
        eval_count=31 if with_usage else None,
    )


def _build_real_gemini_response(*, with_usage: bool = True) -> genai_types.GenerateContentResponse:
    return genai_types.GenerateContentResponse(
        candidates=[
            genai_types.Candidate(
                content=genai_types.Content(
                    role="model",
                    parts=[genai_types.Part(text=SENTINEL_REPLY)],
                )
            )
        ],
        usage_metadata=(
            genai_types.GenerateContentResponseUsageMetadata(
                prompt_token_count=128,
                candidates_token_count=29,
                total_token_count=157,
            )
            if with_usage
            else None
        ),
    )


def test_real_provider_response_extractors_offline() -> None:
    """SDK extractors accept real OpenAI, Ollama, and Gemini typed responses cleanly."""
    assert usage_from_openai(_build_real_openai_response(with_usage=True)) == (42, 18)
    assert usage_from_openai(_build_real_openai_response(with_usage=False)) is None

    assert usage_from_ollama(_build_real_ollama_response(with_usage=True)) == (64, 31)
    assert usage_from_ollama(_build_real_ollama_response(with_usage=False)) is None

    assert usage_from_gemini(_build_real_gemini_response(with_usage=True)) == (128, 29)
    assert usage_from_gemini(_build_real_gemini_response(with_usage=False)) is None


def test_openai_compatible_contract_success_and_privacy(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify OpenAI-compatible path emits measured telemetry without leaking prompt/reply/keys."""
    llm_secret = "provider-key-no-leak-000"
    monkeypatch.setenv("KESTREL_API_KEY", _make_fake_kestrel_key())
    monkeypatch.setenv("KESTREL_BASE_URL", "http://127.0.0.1:8000")
    monkeypatch.setenv("KESTREL_EXAMPLE_PROVIDER", "groq")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.groq.com/openai/v1")
    monkeypatch.setenv("LLM_API_KEY", llm_secret)
    monkeypatch.setenv("LLM_MODEL", "llama-3.1-8b-instant")

    captured, mock_http = _capture_transport()
    real_resp = _build_real_openai_response(with_usage=True)

    class _FakeCompletions:
        def create(self, **kwargs: Any) -> ChatCompletion:
            assert kwargs["model"] == "llama-3.1-8b-instant"
            return real_resp

    class _FakeChat:
        completions = _FakeCompletions()

    class _FakeOpenAIClient:
        chat = _FakeChat()

    rc = openai_compatible_chat.run_openai_example(
        prompt=SENTINEL_PROMPT,
        kestrel_http_client=mock_http,
        provider_factory=lambda key, base: _FakeOpenAIClient(),
    )
    out = capsys.readouterr()

    assert rc == EXIT_SUCCESS
    assert len(captured) == 1
    ev = captured[0]
    assert ev["provider"] == "groq"
    assert ev["model"] == "llama-3.1-8b-instant"
    assert ev["input_tokens"] == 42
    assert ev["output_tokens"] == 18
    assert ev["token_source"] == "measured"
    assert ev["status"] == "success"
    assert ev.get("error_type") is None
    assert "prompt" not in ev
    assert "response" not in ev

    serialized = json.dumps(ev) + out.out + out.err
    assert SENTINEL_PROMPT not in serialized
    assert SENTINEL_REPLY not in serialized
    assert llm_secret not in serialized
    assert _make_fake_kestrel_key() not in serialized


def test_ollama_native_contract_success_and_estimated_fallback(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify native Ollama script maps ChatResponse usage and falls back to estimated cleanly."""
    monkeypatch.setenv("KESTREL_API_KEY", _make_fake_kestrel_key())
    monkeypatch.setenv("KESTREL_BASE_URL", "http://127.0.0.1:8000")
    monkeypatch.setenv("OLLAMA_MODEL", "llama3.2")
    monkeypatch.delenv("OLLAMA_HOST", raising=False)

    captured, mock_http = _capture_transport()
    responses = iter(
        [
            _build_real_ollama_response(with_usage=True),
            _build_real_ollama_response(with_usage=False),
        ]
    )

    class _FakeOllamaClient:
        def chat(self, **kwargs: Any) -> ollama.ChatResponse:
            assert kwargs["model"] == "llama3.2"
            return next(responses)

    rc1 = ollama_native_chat.run_ollama_example(
        prompt=SENTINEL_PROMPT,
        kestrel_http_client=mock_http,
        provider_factory=lambda host: _FakeOllamaClient(),
    )
    rc2 = ollama_native_chat.run_ollama_example(
        prompt=SENTINEL_PROMPT,
        kestrel_http_client=mock_http,
        provider_factory=lambda host: _FakeOllamaClient(),
    )
    out = capsys.readouterr()

    assert rc1 == EXIT_SUCCESS
    assert rc2 == EXIT_SUCCESS
    assert len(captured) == 2

    assert captured[0]["provider"] == "ollama"
    assert captured[0]["model"] == "llama3.2"
    assert captured[0]["input_tokens"] == 64
    assert captured[0]["output_tokens"] == 31
    assert captured[0]["token_source"] == "measured"
    assert captured[0]["status"] == "success"

    assert captured[1]["token_source"] == "estimated"
    assert captured[1]["input_tokens"] == max(1, len(SENTINEL_PROMPT) // 4)
    assert captured[1]["output_tokens"] == max(1, len(SENTINEL_REPLY) // 4)

    serialized = json.dumps(captured) + out.out + out.err
    assert SENTINEL_PROMPT not in serialized
    assert SENTINEL_REPLY not in serialized


def test_gemini_generate_contract_success_and_privacy(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify google-genai script records GenerateContentResponse token metadata safely."""
    gemini_secret = "gemini-key-no-leak-000"
    monkeypatch.setenv("KESTREL_API_KEY", _make_fake_kestrel_key())
    monkeypatch.setenv("KESTREL_BASE_URL", "http://127.0.0.1:8000")
    monkeypatch.setenv("GEMINI_API_KEY", gemini_secret)
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")

    captured, mock_http = _capture_transport()
    real_resp = _build_real_gemini_response(with_usage=True)

    class _FakeModels:
        def generate_content(self, **kwargs: Any) -> genai_types.GenerateContentResponse:
            assert kwargs["model"] == "gemini-2.5-flash"
            return real_resp

    class _FakeGenAIClient:
        models = _FakeModels()

    rc = gemini_generate.run_gemini_example(
        prompt=SENTINEL_PROMPT,
        kestrel_http_client=mock_http,
        provider_factory=lambda key: _FakeGenAIClient(),
    )
    out = capsys.readouterr()

    assert rc == EXIT_SUCCESS
    assert len(captured) == 1
    ev = captured[0]
    assert ev["provider"] == "google"
    assert ev["model"] == "gemini-2.5-flash"
    assert ev["input_tokens"] == 128
    assert ev["output_tokens"] == 29
    assert ev["token_source"] == "measured"
    assert ev["status"] == "success"

    serialized = json.dumps(ev) + out.out + out.err
    assert SENTINEL_PROMPT not in serialized
    assert SENTINEL_REPLY not in serialized
    assert gemini_secret not in serialized


def test_fail_flag_and_provider_exception_emit_error_telemetry_and_exit_1(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify --fail and provider exceptions emit status=error telemetry and exit with code 1."""
    monkeypatch.setenv("KESTREL_API_KEY", _make_fake_kestrel_key())
    monkeypatch.setenv("KESTREL_BASE_URL", "http://127.0.0.1:8000")
    monkeypatch.setenv("KESTREL_EXAMPLE_PROVIDER", "groq")
    monkeypatch.setenv("LLM_API_KEY", "fake-llm-key")
    monkeypatch.setenv("LLM_MODEL", "llama-3.1-8b-instant")
    monkeypatch.setenv("OLLAMA_MODEL", "llama3.2")
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")

    captured_fail, mock_http_fail = _capture_transport()

    class _UnusedClient:
        pass

    assert (
        openai_compatible_chat.run_openai_example(
            prompt=SENTINEL_PROMPT,
            fail=True,
            kestrel_http_client=mock_http_fail,
            provider_factory=lambda k, b: _UnusedClient(),
        )
        == EXIT_RUNTIME_ERROR
    )
    assert (
        ollama_native_chat.run_ollama_example(
            prompt=SENTINEL_PROMPT,
            fail=True,
            kestrel_http_client=mock_http_fail,
            provider_factory=lambda h: _UnusedClient(),
        )
        == EXIT_RUNTIME_ERROR
    )
    assert (
        gemini_generate.run_gemini_example(
            prompt=SENTINEL_PROMPT,
            fail=True,
            kestrel_http_client=mock_http_fail,
            provider_factory=lambda k: _UnusedClient(),
        )
        == EXIT_RUNTIME_ERROR
    )

    assert len(captured_fail) == 3
    for ev in captured_fail:
        assert ev["status"] == "error"
        assert ev["error_type"] == "SimulatedProviderError"

    # Real runtime exception from provider client also emits error class name and exits 1
    captured_exc, mock_http_exc = _capture_transport()

    class _BoomModels:
        def generate_content(self, **kwargs: Any) -> Any:
            raise TimeoutError("upstream timeout")

    class _BoomGenAI:
        models = _BoomModels()

    rc_exc = gemini_generate.run_gemini_example(
        prompt=SENTINEL_PROMPT,
        fail=False,
        kestrel_http_client=mock_http_exc,
        provider_factory=lambda k: _BoomGenAI(),
    )
    assert rc_exc == EXIT_RUNTIME_ERROR
    assert len(captured_exc) == 1
    assert captured_exc[0]["status"] == "error"
    assert captured_exc[0]["error_type"] == "TimeoutError"


def test_missing_or_invalid_config_exits_2_without_sending_telemetry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Missing env vars or invalid URLs exit 2 before calling any provider or ingest endpoint."""
    for key in (
        "KESTREL_API_KEY",
        "KESTREL_BASE_URL",
        "LLM_API_KEY",
        "LLM_MODEL",
        "LLM_BASE_URL",
        "OLLAMA_MODEL",
        "GEMINI_API_KEY",
        "GEMINI_MODEL",
    ):
        monkeypatch.delenv(key, raising=False)

    assert openai_compatible_chat.main([]) == EXIT_CONFIG_ERROR
    assert ollama_native_chat.main([]) == EXIT_CONFIG_ERROR
    assert gemini_generate.main([]) == EXIT_CONFIG_ERROR

    # Present provider vars but invalid KESTREL_BASE_URL also exits 2
    monkeypatch.setenv("KESTREL_API_KEY", _make_fake_kestrel_key())
    monkeypatch.setenv("KESTREL_BASE_URL", "ftp://invalid")
    monkeypatch.setenv("OLLAMA_MODEL", "llama3.2")
    assert ollama_native_chat.main([]) == EXIT_CONFIG_ERROR
