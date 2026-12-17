"""Native Ollama chat telemetry example using kestrel-client."""

from __future__ import annotations

import sys
from collections.abc import Callable
from typing import Any

import httpx
import ollama
from kestrel_client import usage_from_ollama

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

OllamaClientFactory = Callable[[str | None], Any]


def _default_ollama_factory(host: str | None) -> Any:
    return ollama.Client(host=host) if host else ollama.Client()


def run_ollama_example(
    *,
    prompt: str,
    fail: bool = False,
    kestrel_http_client: httpx.Client | None = None,
    provider_factory: OllamaClientFactory | None = None,
) -> int:
    """Execute one native Ollama chat request wrapped in kestrel.track()."""
    try:
        model = require_env("OLLAMA_MODEL")
        raw_host = optional_env("OLLAMA_HOST", "")
        host = validate_http_url(raw_host, "OLLAMA_HOST") if raw_host else None
        kestrel = init_kestrel_client(
            default_app_name="kestrel-example-ollama",
            http_client=kestrel_http_client,
        )
    except ConfigError as exc:
        print_safe_config_error(exc)
        return EXIT_CONFIG_ERROR

    factory = provider_factory or _default_ollama_factory
    client = factory(host)

    exit_code = EXIT_SUCCESS
    usage_source = "none"
    try:
        with kestrel.track(provider="ollama", model=model) as call:
            if fail:
                raise SimulatedProviderError("Simulated Ollama failure (--fail)")
            response = client.chat(
                model=model,
                messages=[{"role": "user", "content": prompt}],
            )
            usage = usage_from_ollama(response)
            if usage is not None:
                call.set_usage(*usage, source="measured")
                usage_source = "measured"
            else:
                msg = (
                    response.get("message")
                    if isinstance(response, dict)
                    else getattr(response, "message", None)
                )
                reply_text = (
                    msg.get("content") if isinstance(msg, dict) else getattr(msg, "content", None)
                )
                call.set_estimated_usage(
                    prompt_text=prompt,
                    completion_text=reply_text if isinstance(reply_text, str) else None,
                )
                usage_source = "estimated"
    except Exception as exc:
        print(
            f"Provider call failed: provider=ollama model={model} error={type(exc).__name__}",
            file=sys.stderr,
        )
        exit_code = EXIT_RUNTIME_ERROR
    finally:
        stats = flush_safely(kestrel)

    if exit_code == EXIT_SUCCESS:
        print(
            f"Success: provider=ollama model={model} "
            f"token_source={usage_source} queued={stats['queued']} dropped={stats['dropped']}"
        )
    return exit_code


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint for native Ollama telemetry example."""
    parser = build_base_parser("Send native Ollama telemetry via kestrel-client.")
    args = parser.parse_args(argv)
    return run_ollama_example(prompt=args.prompt, fail=args.fail)


if __name__ == "__main__":
    raise SystemExit(main())
