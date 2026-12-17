"""OpenAI-compatible (OpenAI, Groq, vLLM, etc.) telemetry example using kestrel-client."""

from __future__ import annotations

import sys
from collections.abc import Callable
from typing import Any

import httpx
from kestrel_client import usage_from_openai
from openai import OpenAI

from common import (
    EXIT_CONFIG_ERROR,
    EXIT_RUNTIME_ERROR,
    EXIT_SUCCESS,
    ConfigError,
    SimulatedProviderError,
    build_base_parser,
    flush_safely,
    init_kestrel_client,
    optional_env,
    print_safe_config_error,
    require_env,
    validate_http_url,
)

OpenAIClientFactory = Callable[[str, str | None], Any]


def _default_openai_factory(api_key: str, base_url: str | None) -> Any:
    return OpenAI(api_key=api_key, base_url=base_url)


def run_openai_example(
    *,
    prompt: str,
    fail: bool = False,
    kestrel_http_client: httpx.Client | None = None,
    provider_factory: OpenAIClientFactory | None = None,
) -> int:
    """Execute one OpenAI-compatible chat request wrapped in kestrel.track()."""
    try:
        provider = optional_env("KESTREL_EXAMPLE_PROVIDER", "openai")
        llm_api_key = require_env("LLM_API_KEY")
        llm_model = require_env("LLM_MODEL")
        raw_base_url = optional_env("LLM_BASE_URL", "")
        llm_base_url = validate_http_url(raw_base_url, "LLM_BASE_URL") if raw_base_url else None
        kestrel = init_kestrel_client(
            default_app_name="kestrel-example-openai",
            http_client=kestrel_http_client,
        )
    except ConfigError as exc:
        print_safe_config_error(exc)
        return EXIT_CONFIG_ERROR

    factory = provider_factory or _default_openai_factory
    client = factory(llm_api_key, llm_base_url)

    exit_code = EXIT_SUCCESS
    usage_source = "none"
    try:
        with kestrel.track(provider=provider, model=llm_model) as call:
            if fail:
                raise SimulatedProviderError("Simulated OpenAI-compatible failure (--fail)")
            response = client.chat.completions.create(
                model=llm_model,
                messages=[{"role": "user", "content": prompt}],
                max_tokens=64,
            )
            usage = usage_from_openai(response)
            if usage is not None:
                call.set_usage(*usage, source="measured")
                usage_source = "measured"
            else:
                choices = getattr(response, "choices", None) or []
                first_msg = getattr(choices[0], "message", None) if choices else None
                reply_text = getattr(first_msg, "content", None)
                call.set_estimated_usage(
                    prompt_text=prompt,
                    completion_text=reply_text if isinstance(reply_text, str) else None,
                )
                usage_source = "estimated"
    except Exception as exc:
        print(
            f"Provider call failed: provider={provider} model={llm_model} "
            f"error={type(exc).__name__}",
            file=sys.stderr,
        )
        exit_code = EXIT_RUNTIME_ERROR
    finally:
        stats = flush_safely(kestrel)

    if exit_code == EXIT_SUCCESS:
        print(
            f"Success: provider={provider} model={llm_model} "
            f"token_source={usage_source} queued={stats['queued']} dropped={stats['dropped']}"
        )
    return exit_code


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for OpenAI-compatible telemetry example."""
    parser = build_base_parser("Send OpenAI-compatible chat telemetry via kestrel-client.")
    args = parser.parse_args(argv)
    return run_openai_example(prompt=args.prompt, fail=args.fail)


if __name__ == "__main__":
    raise SystemExit(main())
