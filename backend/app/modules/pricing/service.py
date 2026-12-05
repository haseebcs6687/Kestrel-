"""Pricing rule creation and backfill workflow services with audit trail."""

from datetime import date
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.audit import service as audit_service
from app.modules.auth.models import User
from app.modules.pricing.cost import format_usd
from app.modules.pricing.models import ModelPrice
from app.modules.pricing.repository import BackfillStats, PricingRepository


class DuplicatePriceError(Exception):  # noqa: N818
    """Raised when creating a pricing rule for an existing (workspace, provider, model, date)."""


def create_model_price(
    db: Session,
    *,
    actor_user: User,
    provider: str,
    model: str,
    input_per_1m_usd: Decimal,
    output_per_1m_usd: Decimal,
    source_url: str,
    effective_from: date,
) -> ModelPrice:
    """Create a workspace model pricing rule and record an audit event."""
    repo = PricingRepository(session=db, workspace_id=actor_user.workspace_id)
    try:
        price = repo.create_price(
            provider=provider,
            model=model,
            input_per_1m_usd=input_per_1m_usd,
            output_per_1m_usd=output_per_1m_usd,
            source_url=source_url,
            effective_from=effective_from,
            created_by_user_id=actor_user.id,
        )
    except IntegrityError as exc:
        db.rollback()
        orig = str(exc.orig) if exc.orig else ""
        if "uq_model_prices_workspace_provider_model_effective_from" in orig:
            raise DuplicatePriceError("A price for this model and date already exists") from exc
        raise

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="pricing.model_created",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="model_price",
        target_id=str(price.id),
        details={
            "provider": provider,
            "model": model,
            "effective_from": effective_from.isoformat(),
            "input_per_1m_usd": format_usd(input_per_1m_usd),
            "output_per_1m_usd": format_usd(output_per_1m_usd),
            "source_url": source_url,
        },
    )
    db.commit()
    db.refresh(price)
    return price


def backfill_workspace_prices(
    db: Session,
    *,
    actor_user: User,
    provider: str | None = None,
    model: str | None = None,
    from_date: date | None = None,
    to_date: date | None = None,
) -> BackfillStats:
    """Backfill cost snapshots for unpriced workspace usage events and record an audit event."""
    repo = PricingRepository(session=db, workspace_id=actor_user.workspace_id)
    stats = repo.backfill_unpriced_events(
        provider=provider,
        model=model,
        from_date=from_date,
        to_date=to_date,
    )

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="pricing.backfill",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="usage_events",
        details={
            "updated": stats.updated,
            "skipped": stats.skipped,
            "more_available": stats.more_available,
            "provider": provider,
            "model": model,
            "from_date": from_date.isoformat() if from_date is not None else None,
            "to_date": to_date.isoformat() if to_date is not None else None,
        },
    )
    db.commit()
    return stats
