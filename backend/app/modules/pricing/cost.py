"""Pure Decimal cost computation, price selection, and plain-string formatting helpers."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Protocol

TOKENS_PER_MILLION = Decimal("1000000")
COST_QUANTUM = Decimal("0.00000001")


class PriceRule(Protocol):
    """Protocol representing a pricing rule inspected by select_price."""

    provider: str
    model: str
    effective_from: date
    input_per_1m_usd: Decimal
    output_per_1m_usd: Decimal


@dataclass(frozen=True, slots=True)
class PriceSnapshot:
    """Resolved per-1M-token USD pricing rates frozen onto an event."""

    input_per_1m_usd: Decimal
    output_per_1m_usd: Decimal


def compute_cost_usd(
    input_tokens: int,
    output_tokens: int,
    input_per_1m_usd: Decimal,
    output_per_1m_usd: Decimal,
) -> Decimal:
    """Compute event cost in USD rounded half-up to 8 decimal places (NUMERIC(18, 8))."""
    if input_tokens < 0 or output_tokens < 0:
        raise ValueError("Token counts must be non-negative")
    if input_per_1m_usd < Decimal("0") or output_per_1m_usd < Decimal("0"):
        raise ValueError("Token rates must be non-negative")

    raw_cost = (
        Decimal(input_tokens) * input_per_1m_usd + Decimal(output_tokens) * output_per_1m_usd
    ) / TOKENS_PER_MILLION
    return raw_cost.quantize(COST_QUANTUM, rounding=ROUND_HALF_UP)


def select_price(
    prices: Sequence[PriceRule],
    provider: str,
    model: str,
    occurred_on: date,
) -> PriceSnapshot | None:
    """Return the latest effective PriceSnapshot for (provider, model) on or before occurred_on."""
    best_rule: PriceRule | None = None
    for rule in prices:
        if rule.provider != provider or rule.model != model:
            continue
        if rule.effective_from > occurred_on:
            continue
        if best_rule is None or rule.effective_from > best_rule.effective_from:
            best_rule = rule

    if best_rule is None:
        return None
    return PriceSnapshot(
        input_per_1m_usd=best_rule.input_per_1m_usd,
        output_per_1m_usd=best_rule.output_per_1m_usd,
    )


def format_usd(value: Decimal | None) -> str | None:
    """Format a Decimal USD amount as an 8-decimal plain string with no exponent."""
    if value is None:
        return None
    quantized = value.quantize(COST_QUANTUM, rounding=ROUND_HALF_UP)
    return f"{quantized:.8f}"
