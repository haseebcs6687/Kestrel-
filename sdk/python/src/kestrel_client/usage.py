"""Duck-typed token usage extractors and privacy-preserving local estimator."""

from __future__ import annotations

from typing import Any


def _get_attr_or_key(obj: Any, name: str) -> Any:
    if isinstance(obj, dict):
        return obj.get(name)
    return getattr(obj, name, None)


def _as_non_negative_int(value: Any) -> int | None:
    if isinstance(value, int) and not isinstance(value, bool) and value >= 0:
        return value
    return None


def usage_from_openai(resp: Any) -> tuple[int, int] | None:
    """Extract (input_tokens, output_tokens) from OpenAI, Groq, or OpenAI-compatible responses."""
    usage = _get_attr_or_key(resp, "usage")
    if usage is None:
        return None
    prompt_tokens = _as_non_negative_int(_get_attr_or_key(usage, "prompt_tokens"))
    completion_tokens = _as_non_negative_int(_get_attr_or_key(usage, "completion_tokens"))
    if prompt_tokens is None or completion_tokens is None:
        return None
    return prompt_tokens, completion_tokens


def usage_from_ollama(resp: Any) -> tuple[int, int] | None:
    """Extract (input_tokens, output_tokens) from native Ollama API responses."""
    prompt_eval_count = _as_non_negative_int(_get_attr_or_key(resp, "prompt_eval_count"))
    eval_count = _as_non_negative_int(_get_attr_or_key(resp, "eval_count"))
    if prompt_eval_count is None or eval_count is None:
        return None
    return prompt_eval_count, eval_count


def usage_from_gemini(resp: Any) -> tuple[int, int] | None:
    """Extract (input_tokens, output_tokens) from Gemini usage_metadata or usageMetadata."""
    metadata = _get_attr_or_key(resp, "usage_metadata")
    if metadata is None:
        metadata = _get_attr_or_key(resp, "usageMetadata")
    if metadata is None:
        return None
    prompt_count = _as_non_negative_int(_get_attr_or_key(metadata, "prompt_token_count"))
    if prompt_count is None:
        prompt_count = _as_non_negative_int(_get_attr_or_key(metadata, "promptTokenCount"))
    if prompt_count is None:
        return None
    raw_candidates = _get_attr_or_key(metadata, "candidates_token_count")
    if raw_candidates is None:
        raw_candidates = _get_attr_or_key(metadata, "candidatesTokenCount")
    if raw_candidates is None:
        raw_candidates = 0
    candidates_count = _as_non_negative_int(raw_candidates)
    if candidates_count is None:
        return None
    # Thinking tokens are billed as output but are not part of candidates_token_count.
    raw_thoughts = _get_attr_or_key(metadata, "thoughts_token_count")
    if raw_thoughts is None:
        raw_thoughts = _get_attr_or_key(metadata, "thoughtsTokenCount")
    thoughts_count = _as_non_negative_int(raw_thoughts) or 0
    return prompt_count, candidates_count + thoughts_count


def estimate_tokens(text: str | None) -> int:
    """Estimate token count locally using max(1, len(text) // 4) for non-empty strings."""
    if not text:
        return 0
    return max(1, len(text) // 4)
