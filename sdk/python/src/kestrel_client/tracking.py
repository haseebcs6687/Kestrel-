"""Tracking Call object for recording token usage and latency safely."""

from __future__ import annotations

from kestrel_client.usage import estimate_tokens


class Call:
    """Context object yielded inside KestrelClient.track() blocks."""

    __slots__ = ("_input_tokens", "_output_tokens", "_token_source", "_usage_set")

    def __init__(self) -> None:
        self._input_tokens: int = 0
        self._output_tokens: int = 0
        self._token_source: str = "estimated"  # noqa: S105
        self._usage_set: bool = False

    def set_usage(
        self,
        input_tokens: int,
        output_tokens: int,
        source: str = "measured",
    ) -> None:
        """Record token counts reported by the LLM provider."""
        self._input_tokens = input_tokens
        self._output_tokens = output_tokens
        self._token_source = source
        self._usage_set = True

    def set_estimated_usage(
        self,
        prompt_text: str | None = None,
        completion_text: str | None = None,
    ) -> None:
        """Estimate tokens locally without storing or sending any prompt/completion text."""
        self._input_tokens = estimate_tokens(prompt_text)
        self._output_tokens = estimate_tokens(completion_text)
        self._token_source = "estimated"  # noqa: S105
        self._usage_set = True
