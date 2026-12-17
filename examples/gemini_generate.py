"""Google Gemini (google-genai) telemetry example using kestrel-client."""

from __future__ import annotations

import sys
from collections.abc import Callable
from typing import Any

import httpx
from google import genai
from kestrel_client import usage_from_gemini

from common import (
    EXIT_CONFIG_ERROR,
    EXIT_RUNTIME_ERROR,
    EXIT_SUCCESS,
    ConfigError,
    SimulatedProviderError,
    build_base_parser,
    flush_safely,
    init_kestrel_client,
    print_safe_config_error,
    require_env,
)

GeminiClientFactory = Callable[[str], Any]


def _default_gemini_factory(api_key: str) -> Any:
    return genai.Client(api_key=api_key)


def run_gemini_example(
    *,
    prompt: str,
    fail: bool = False,
    kestrel_http_client: httpx.Client | None = None,
    provider_factory: GeminiClientFactory | None = None,
) -> int:
    """Execute one Gemini generate_content call wrapped in kestrel.track()."""
    try:
        gemini_api_key = require_env("GEMINI_API_KEY")
        gemini_model = require_env("GEMINI_MODEL")
        kestrel = init_kestrel_client(
            default_app_name="kestrel-example-gemini",
            http_client=kestrel_http_client,
        )
    except ConfigError as exc:
        print_safe_config_error(exc)
        return EXIT_CONFIG_ERROR

    factory = provider_factory or _default_gemini_factory
    client = factory(gemini_api_key)

    exit_code = EXIT_SUCCESS
    usage_source = "none"
    try:
        with kestrel.track(provider="google", model=gemini_model) as call:
            if fail:
                raise SimulatedProviderError("Simulated Gemini failure (--fail)")
            response = client.models.generate_content(
                model=gemini_model,
                contents=prompt,
            )
            usage = usage_from_gemini(response)
            if usage is not None:
                call.set_usage(*usage, source="measured")
                usage_source = "measured"
            else:
                reply_text = getattr(response, "text", None)
                call.set_estimated_usage(
                    prompt_text=prompt,
                    completion_text=reply_text if isinstance(reply_text, str) else None,
                )
                usage_source = "estimated"
    except Exception as exc:
        print(
            f"Provider call failed: provider=google model={gemini_model} "
            f"error={type(exc).__name__}",
            file=sys.stderr,
        )
        exit_code = EXIT_RUNTIME_ERROR
    finally:
        stats = flush_safely(kestrel)

    if exit_code == EXIT_SUCCESS:
        print(
            f"Success: provider=google model={gemini_model} "
            f"token_source={usage_source} queued={stats['queued']} dropped={stats['dropped']}"
        )
    return exit_code


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for Google Gemini telemetry example."""
    parser = build_base_parser("Send Google Gemini telemetry via kestrel-client.")
    args = parser.parse_args(argv)
    return run_gemini_example(prompt=args.prompt, fail=args.fail)


if __name__ == "__main__":
    raise SystemExit(main())
