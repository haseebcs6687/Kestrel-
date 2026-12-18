"""Telemetry ingestion service implementing idempotent PostgreSQL persistence."""

import uuid
from datetime import UTC
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.metrics import record_ingest_event
from app.modules.ingest.schemas import IngestEventRequest
from app.modules.pricing.cost import PriceSnapshot, compute_cost_usd
from app.modules.pricing.repository import PricingRepository
from app.modules.usage.models import UsageEvent


def build_ingest_insert_statement(
    *,
    workspace_id: uuid.UUID,
    payload: IngestEventRequest,
    price: PriceSnapshot | None = None,
):
    """Build PostgreSQL INSERT ... ON CONFLICT DO NOTHING statement for usage_events."""
    computed_total = payload.input_tokens + payload.output_tokens

    input_price: Decimal | None = None
    output_price: Decimal | None = None
    estimated_cost: Decimal | None = None
    cost_basis = "none"

    if price is not None:
        input_price = price.input_per_1m_usd
        output_price = price.output_per_1m_usd
        estimated_cost = compute_cost_usd(
            payload.input_tokens,
            payload.output_tokens,
            price.input_per_1m_usd,
            price.output_per_1m_usd,
        )
        cost_basis = "list_price"

    return (
        pg_insert(UsageEvent)
        .values(
            workspace_id=workspace_id,
            idempotency_key=payload.idempotency_key,
            occurred_at=payload.occurred_at,
            app_name=payload.app_name,
            provider=payload.provider,
            model=payload.model,
            input_tokens=payload.input_tokens,
            output_tokens=payload.output_tokens,
            total_tokens=computed_total,
            token_source=payload.token_source,
            latency_ms=payload.latency_ms,
            status=payload.status,
            error_type=payload.error_type,
            input_price_per_1m_usd=input_price,
            output_price_per_1m_usd=output_price,
            estimated_cost_usd=estimated_cost,
            cost_basis=cost_basis,
        )
        .on_conflict_do_nothing(
            index_elements=["workspace_id", "idempotency_key"],
            index_where=text("idempotency_key IS NOT NULL"),
        )
        .returning(UsageEvent.id)
    )


def ingest_event(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    payload: IngestEventRequest,
) -> int | None:
    """Persist a validated telemetry event idempotently with effective price snapshot resolution.

    Returns the created UsageEvent id, or None if suppressed due to an idempotency conflict.
    Commits the active transaction (including throttled API key last_used_at updates).
    """
    pricing_repo = PricingRepository(session=db, workspace_id=workspace_id)
    price = pricing_repo.get_effective_price(
        provider=payload.provider,
        model=payload.model,
        occurred_on=payload.occurred_at.astimezone(UTC).date(),
    )
    stmt = build_ingest_insert_statement(workspace_id=workspace_id, payload=payload, price=price)
    inserted_id = db.scalar(stmt)
    db.commit()
    record_ingest_event(
        status=payload.status if inserted_id is not None else "duplicate",
        provider=payload.provider,
    )
    return inserted_id
