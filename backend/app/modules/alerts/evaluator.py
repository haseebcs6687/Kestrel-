"""Pure threshold comparison, deduplication key, and incident state-transition logic."""

import uuid
from decimal import Decimal
from typing import Literal

AlertTransition = Literal["fire", "keep_firing", "resolve", "noop"]

_COMPARATOR_SYMBOLS: dict[str, str] = {
    "gt": ">",
    "gte": ">=",
    "eq": "==",
}


def build_dedupe_key(
    *,
    rule_id: uuid.UUID,
    scope_provider: str | None,
    scope_model: str | None,
) -> str:
    """Build deterministic active-alert deduplication key for a rule and its scope."""
    provider_part = scope_provider.strip() if scope_provider else "*"
    model_part = scope_model.strip() if scope_model else "*"
    return f"rule:{rule_id}:p:{provider_part}:m:{model_part}"


def compare_threshold(observed: Decimal, comparator: str, threshold: Decimal) -> bool:
    """Evaluate exact Decimal threshold condition without floating-point inaccuracy."""
    if comparator == "gt":
        return observed > threshold
    if comparator == "gte":
        return observed >= threshold
    if comparator == "eq":
        return observed == threshold
    raise ValueError(f"Unsupported alert comparator: {comparator}")


def decide_alert_transition(*, breached: bool, existing_firing: bool) -> AlertTransition:
    """Choose deterministic lifecycle action given current breach state and active incident."""
    if breached and not existing_firing:
        return "fire"
    if breached and existing_firing:
        return "keep_firing"
    if not breached and existing_firing:
        return "resolve"
    return "noop"


def _plain_number(value: Decimal) -> str:
    """Drop the storage scale's trailing zeros without switching to exponent notation."""
    text = f"{value:f}"
    return text.rstrip("0").rstrip(".") if "." in text else text


def format_alert_summary(
    *,
    rule_name: str,
    metric: str,
    comparator: str,
    observed: Decimal,
    threshold: Decimal,
) -> str:
    """Format concise human-readable incident summary bounded to 500 characters."""
    symbol = _COMPARATOR_SYMBOLS.get(comparator, comparator)
    raw = (
        f"{rule_name}: {metric} is {_plain_number(observed)} "
        f"(threshold {symbol} {_plain_number(threshold)})"
    )
    return raw[:500]
