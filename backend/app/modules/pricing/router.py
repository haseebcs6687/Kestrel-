"""Workspace pricing management, unpriced model listing, and backfill endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.auth.dependencies import AdminUser, CurrentUser
from app.modules.pricing.repository import PricingRepository
from app.modules.pricing.schemas import (
    BackfillRequest,
    BackfillResponse,
    PriceCreate,
    PriceRead,
    UnpricedModelItem,
)
from app.modules.pricing.service import backfill_workspace_prices, create_model_price

router = APIRouter(prefix="/pricing", tags=["pricing"])


@router.get(
    "/models",
    response_model=list[PriceRead],
    status_code=status.HTTP_200_OK,
    summary="List model pricing rules in caller's workspace",
)
def list_model_prices(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
    provider: Annotated[str | None, Query(max_length=64)] = None,
    model: Annotated[str | None, Query(max_length=128)] = None,
) -> list[PriceRead]:
    """List workspace model pricing rules ordered by provider, model, effective_from DESC."""
    repo = PricingRepository(session=db, workspace_id=current_user.workspace_id)
    prices = repo.list_prices(limit=limit, offset=offset, provider=provider, model=model)
    return [PriceRead.model_validate(p) for p in prices]


@router.post(
    "/models",
    response_model=PriceRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a model pricing rule (Admin only)",
)
def create_price_rule(
    payload: PriceCreate,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> PriceRead:
    """Create a new workspace-scoped model pricing rule effective from the given date."""
    price = create_model_price(
        db,
        actor_user=admin_user,
        provider=payload.provider,
        model=payload.model,
        input_per_1m_usd=payload.input_per_1m_usd,
        output_per_1m_usd=payload.output_per_1m_usd,
        source_url=payload.source_url,
        effective_from=payload.effective_from,
    )
    return PriceRead.model_validate(price)


@router.get(
    "/unpriced",
    response_model=list[UnpricedModelItem],
    status_code=status.HTTP_200_OK,
    summary="List unpriced (provider, model) pairs seen in workspace telemetry",
)
def list_unpriced_models(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    days: Annotated[int, Query(ge=1, le=365)] = 90,
) -> list[UnpricedModelItem]:
    """List unpriced model telemetry pairs from the trailing window ordered by event count."""
    repo = PricingRepository(session=db, workspace_id=current_user.workspace_id)
    items = repo.list_unpriced_models(days=days)
    return [
        UnpricedModelItem(
            provider=item.provider,
            model=item.model,
            event_count=item.event_count,
            first_seen_at=item.first_seen_at,
            last_seen_at=item.last_seen_at,
        )
        for item in items
    ]


@router.post(
    "/backfill",
    response_model=BackfillResponse,
    status_code=status.HTTP_200_OK,
    summary="Backfill cost snapshots for unpriced usage events (Admin only)",
)
def trigger_price_backfill(
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
    payload: BackfillRequest | None = None,
) -> BackfillResponse:
    """Apply matching historical pricing rules to up to 50,000 unpriced workspace events."""
    req = payload or BackfillRequest()
    stats = backfill_workspace_prices(
        db,
        actor_user=admin_user,
        provider=req.provider,
        model=req.model,
        from_date=req.from_date,
        to_date=req.to_date,
    )
    return BackfillResponse(
        updated=stats.updated,
        skipped=stats.skipped,
        more_available=stats.more_available,
    )
