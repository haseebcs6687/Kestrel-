"""Telemetry ingestion service implementing idempotent PostgreSQL persistence."""

import uuid

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.modules.ingest.schemas import IngestEventRequest
from app.modules.usage.models import UsageEvent


def build_ingest_insert_statement(
    *,
    workspace_id: uuid.UUID,
    payload: IngestEventRequest,
):
    """Build PostgreSQL INSERT ... ON CONFLICT DO NOTHING statement for usage_events."""
    computed_total = payload.input_tokens + payload.output_tokens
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
            input_price_per_1m_usd=None,
            output_price_per_1m_usd=None,
            estimated_cost_usd=None,
            cost_basis="none",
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
    """Persist a validated telemetry event idempotently (first-write wins).

    Returns the created UsageEvent id, or None if suppressed due to an idempotency conflict.
    Commits the active transaction (including throttled API key last_used_at updates).
    """
    stmt = build_ingest_insert_statement(workspace_id=workspace_id, payload=payload)
    inserted_id = db.scalar(stmt)
    db.commit()
    return inserted_id
