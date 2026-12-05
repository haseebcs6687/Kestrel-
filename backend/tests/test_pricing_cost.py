"""Tests for pure Decimal cost calculations, rule selection, and Python-vs-SQL parity."""

import random
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.pricing.cost import compute_cost_usd, format_usd, select_price
from app.modules.pricing.models import ModelPrice
from app.modules.pricing.repository import PricingRepository
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace


def test_compute_cost_usd_exact_decimal_and_rounding() -> None:
    """Verify exact Decimal math, zero-token behavior, half-up rounding, and no floats."""
    assert compute_cost_usd(0, 0, Decimal("2.50"), Decimal("10.00")) == Decimal("0.00000000")
    assert compute_cost_usd(1_000_000, 0, Decimal("2.50"), Decimal("10.00")) == Decimal(
        "2.50000000"
    )
    assert compute_cost_usd(0, 1_000_000, Decimal("2.50"), Decimal("10.00")) == Decimal(
        "10.00000000"
    )

    # Mixed: 150 * 2.50 / 1M + 40 * 10.00 / 1M = 0.000375 + 0.0004 = 0.00077500
    mixed = compute_cost_usd(150, 40, Decimal("2.50"), Decimal("10.00"))
    assert isinstance(mixed, Decimal)
    assert mixed == Decimal("0.00077500")

    # Half-up boundary at 9th decimal place:
    # 5 tokens * 0.001 / 1M = 0.000000005 -> 0.00000001
    assert compute_cost_usd(5, 0, Decimal("0.001"), Decimal("0")) == Decimal("0.00000001")
    # 4 tokens * 0.001 / 1M = 0.000000004 -> 0.00000000
    assert compute_cost_usd(4, 0, Decimal("0.001"), Decimal("0")) == Decimal("0.00000000")

    # Large non-negative values stay exact
    large = compute_cost_usd(10_000_000, 10_000_000, Decimal("123.45678901"), Decimal("0.00000009"))
    assert large == Decimal("1234.56789100")


def test_compute_cost_usd_rejects_negative_inputs() -> None:
    """Negative token counts or negative token rates must raise ValueError."""
    with pytest.raises(ValueError, match="Token counts"):
        compute_cost_usd(-1, 10, Decimal("1"), Decimal("1"))
    with pytest.raises(ValueError, match="Token counts"):
        compute_cost_usd(10, -1, Decimal("1"), Decimal("1"))
    with pytest.raises(ValueError, match="Token rates"):
        compute_cost_usd(10, 10, Decimal("-0.01"), Decimal("1"))
    with pytest.raises(ValueError, match="Token rates"):
        compute_cost_usd(10, 10, Decimal("1"), Decimal("-0.01"))


def test_format_usd_plain_decimal_string_without_exponent() -> None:
    """format_usd must never return scientific notation even for tiny/zero Decimals."""
    assert format_usd(None) is None
    assert format_usd(Decimal("0E-8")) == "0.00000000"
    assert format_usd(Decimal("1E-7")) == "0.00000010"
    assert format_usd(Decimal("0.05")) == "0.05000000"
    assert format_usd(Decimal("12.345678905")) == "12.34567891"
    for val in [Decimal("0"), Decimal("0E-12"), Decimal("1E-8"), Decimal("98765.4321")]:
        formatted = format_usd(val)
        assert formatted is not None
        assert "e" not in formatted.lower()


def test_select_price_picks_latest_non_future_exact_match() -> None:
    """select_price picks exact (provider, model) with latest effective_from <= occurred_on."""
    ws_id = uuid.uuid4()
    rules = [
        ModelPrice(
            workspace_id=ws_id,
            provider="openai",
            model="gpt-4o",
            input_per_1m_usd=Decimal("5.00"),
            output_per_1m_usd=Decimal("15.00"),
            source_url="https://openai.com/pricing",
            effective_from=date(2026, 1, 1),
        ),
        ModelPrice(
            workspace_id=ws_id,
            provider="openai",
            model="gpt-4o",
            input_per_1m_usd=Decimal("2.50"),
            output_per_1m_usd=Decimal("10.00"),
            source_url="https://openai.com/pricing",
            effective_from=date(2026, 6, 1),
        ),
        ModelPrice(
            workspace_id=ws_id,
            provider="openai",
            model="gpt-4o",
            input_per_1m_usd=Decimal("1.00"),
            output_per_1m_usd=Decimal("2.00"),
            source_url="https://openai.com/pricing",
            effective_from=date(2026, 12, 20),
        ),
        ModelPrice(
            workspace_id=ws_id,
            provider="anthropic",
            model="gpt-4o",
            input_per_1m_usd=Decimal("99.00"),
            output_per_1m_usd=Decimal("99.00"),
            source_url="https://anthropic.com/pricing",
            effective_from=date(2026, 1, 1),
        ),
    ]

    assert select_price(rules, "openai", "gpt-4o", date(2025, 12, 31)) is None

    jan = select_price(rules, "openai", "gpt-4o", date(2026, 5, 31))
    assert jan is not None and jan.input_per_1m_usd == Decimal("5.00")

    jun_exact = select_price(rules, "openai", "gpt-4o", date(2026, 6, 1))
    assert jun_exact is not None and jun_exact.input_per_1m_usd == Decimal("2.50")

    mid_dec = select_price(rules, "openai", "gpt-4o", date(2026, 12, 10))
    assert mid_dec is not None and mid_dec.input_per_1m_usd == Decimal("2.50")

    assert select_price(rules, "openai", "gpt-4o-mini", date(2026, 12, 10)) is None


def test_python_vs_sql_cost_parity_200_samples(db_session: Session) -> None:
    """Verify SQL backfill arithmetic matches Python compute_cost_usd identically on 200 samples."""
    ws = Workspace(name="Parity WS", slug=f"parity-{uuid.uuid4().hex[:6]}")
    db_session.add(ws)
    db_session.flush()

    rng = random.Random(20261205)  # noqa: S311
    occurred_day = date(2026, 11, 15)
    occurred_at = datetime(2026, 11, 15, 14, 30, 0, tzinfo=UTC)

    expected_by_key: dict[str, Decimal] = {}
    for idx in range(200):
        model_name = f"parity-model-{idx:03d}"
        # Span tiny micro-rates, zero rates, sub-cent fractional precision, and large rates
        in_rate = Decimal(rng.randint(0, 50_000_000)) / Decimal("1000000")
        out_rate = Decimal(rng.randint(0, 50_000_000)) / Decimal("1000000")
        in_rate = in_rate.quantize(Decimal("0.00000001"))
        out_rate = out_rate.quantize(Decimal("0.00000001"))

        in_tokens = rng.randint(0, 5_000_000)
        out_tokens = rng.randint(0, 5_000_000)

        db_session.add(
            ModelPrice(
                workspace_id=ws.id,
                provider="openai",
                model=model_name,
                input_per_1m_usd=in_rate,
                output_per_1m_usd=out_rate,
                source_url="https://example.com/pricing",
                effective_from=occurred_day,
            )
        )
        key = f"parity-{idx:03d}"
        db_session.add(
            UsageEvent(
                workspace_id=ws.id,
                idempotency_key=key,
                occurred_at=occurred_at,
                app_name="parity-app",
                provider="openai",
                model=model_name,
                input_tokens=in_tokens,
                output_tokens=out_tokens,
                total_tokens=in_tokens + out_tokens,
                token_source="measured",
                latency_ms=120,
                status="success",
                cost_basis="none",
            )
        )
        expected_by_key[key] = compute_cost_usd(in_tokens, out_tokens, in_rate, out_rate)

    db_session.flush()

    repo = PricingRepository(session=db_session, workspace_id=ws.id)
    stats = repo.backfill_unpriced_events()
    assert stats.updated == 200
    assert stats.skipped == 0
    assert stats.more_available is False

    events = db_session.scalars(select(UsageEvent).where(UsageEvent.workspace_id == ws.id)).all()
    assert len(events) == 200
    for ev in events:
        assert ev.cost_basis == "list_price"
        assert ev.idempotency_key is not None
        assert ev.estimated_cost_usd == expected_by_key[ev.idempotency_key]
