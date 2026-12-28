"""Workspace-scoped repository for model pricing lookups, unpriced queries, and SQL backfill."""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Date,
    Numeric,
    bindparam,
    cast,
    func,
    literal_column,
    select,
    text,
    update,
)
from sqlalchemy.dialects.postgresql import ARRAY

from app.core.tenancy import WorkspaceScopedRepository
from app.modules.pricing.cost import PriceSnapshot
from app.modules.pricing.models import ModelPrice
from app.modules.usage.models import UsageEvent

BACKFILL_BATCH_LIMIT = 50_000


@dataclass(frozen=True, slots=True)
class UnpricedModelSummary:
    """Aggregated telemetry metadata for unpriced (provider, model) pairs."""

    provider: str
    model: str
    event_count: int
    first_seen_at: datetime
    last_seen_at: datetime


@dataclass(frozen=True, slots=True)
class BackfillStats:
    """Execution outcome of a workspace pricing backfill batch."""

    updated: int
    skipped: int
    more_available: bool


class PricingRepository(WorkspaceScopedRepository):
    """Tenant-isolated repository handling pricing rules and event cost backfill (ADR-022)."""

    def list_prices(
        self,
        *,
        limit: int = 100,
        offset: int = 0,
        provider: str | None = None,
        model: str | None = None,
    ) -> Sequence[ModelPrice]:
        """List pricing rules scoped to workspace_id ordered deterministically."""
        stmt = self.scope(select(ModelPrice), ModelPrice)
        if provider is not None:
            stmt = stmt.where(ModelPrice.provider == provider)
        if model is not None:
            stmt = stmt.where(ModelPrice.model == model)

        stmt = stmt.order_by(
            ModelPrice.provider.asc(),
            ModelPrice.model.asc(),
            ModelPrice.effective_from.desc(),
        )
        stmt = stmt.limit(limit).offset(offset)
        return self.session.scalars(stmt).all()

    def create_price(
        self,
        *,
        provider: str,
        model: str,
        input_per_1m_usd: Decimal,
        output_per_1m_usd: Decimal,
        source_url: str,
        effective_from: date,
        created_by_user_id: uuid.UUID | None,
    ) -> ModelPrice:
        """Persist and flush a new workspace pricing rule."""
        price = ModelPrice(
            workspace_id=self.workspace_id,
            provider=provider,
            model=model,
            input_per_1m_usd=input_per_1m_usd,
            output_per_1m_usd=output_per_1m_usd,
            source_url=source_url,
            effective_from=effective_from,
            created_by_user_id=created_by_user_id,
        )
        self.session.add(price)
        self.session.flush()
        return price

    def get_effective_price(
        self,
        *,
        provider: str,
        model: str,
        occurred_on: date,
    ) -> PriceSnapshot | None:
        """Fetch latest effective rate for (provider, model) where effective_from <= occurred_on."""
        stmt = self.scope(select(ModelPrice), ModelPrice).where(
            ModelPrice.provider == provider,
            ModelPrice.model == model,
            ModelPrice.effective_from <= occurred_on,
        )
        stmt = stmt.order_by(ModelPrice.effective_from.desc()).limit(1)
        row = self.session.scalar(stmt)
        if row is None:
            return None
        return PriceSnapshot(
            input_per_1m_usd=row.input_per_1m_usd,
            output_per_1m_usd=row.output_per_1m_usd,
        )

    def list_unpriced_models(self, *, days: int = 90) -> list[UnpricedModelSummary]:
        """List unpriced (provider, model) pairs in caller's workspace over the trailing window."""
        cutoff = datetime.now(UTC) - timedelta(days=days)
        stmt = (
            select(
                UsageEvent.provider,
                UsageEvent.model,
                func.count(UsageEvent.id).label("event_count"),
                func.min(UsageEvent.occurred_at).label("first_seen_at"),
                func.max(UsageEvent.occurred_at).label("last_seen_at"),
            )
            .where(
                UsageEvent.workspace_id == self.workspace_id,
                UsageEvent.cost_basis == "none",
                UsageEvent.occurred_at >= cutoff,
            )
            .group_by(UsageEvent.provider, UsageEvent.model)
            .order_by(
                literal_column("event_count DESC"),
                UsageEvent.provider.asc(),
                UsageEvent.model.asc(),
            )
        )
        rows = self.session.execute(stmt).all()
        return [
            UnpricedModelSummary(
                provider=row.provider,
                model=row.model,
                event_count=int(row.event_count),
                first_seen_at=row.first_seen_at,
                last_seen_at=row.last_seen_at,
            )
            for row in rows
        ]

    def backfill_unpriced_events(
        self,
        *,
        provider: str | None = None,
        model: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
        batch_limit: int = BACKFILL_BATCH_LIMIT,
    ) -> BackfillStats:
        """Backfill up to batch_limit unpriced events atomically in SQL matching Python rounding."""
        occurred_utc_date = cast(func.timezone("UTC", UsageEvent.occurred_at), Date)

        base_filters: list[Any] = [
            UsageEvent.workspace_id == self.workspace_id,
            UsageEvent.cost_basis == "none",
        ]
        if provider is not None:
            base_filters.append(UsageEvent.provider == provider)
        if model is not None:
            base_filters.append(UsageEvent.model == model)
        if from_date is not None:
            base_filters.append(occurred_utc_date >= from_date)
        if to_date is not None:
            base_filters.append(occurred_utc_date <= to_date)

        # Lateral subquery selecting the single latest effective ModelPrice per event.
        lateral_price = (
            select(
                ModelPrice.input_per_1m_usd.label("input_per_1m_usd"),
                ModelPrice.output_per_1m_usd.label("output_per_1m_usd"),
            )
            .where(
                ModelPrice.workspace_id == UsageEvent.workspace_id,
                ModelPrice.provider == UsageEvent.provider,
                ModelPrice.model == UsageEvent.model,
                ModelPrice.effective_from <= occurred_utc_date,
            )
            .order_by(ModelPrice.effective_from.desc())
            .limit(1)
            .lateral("effective_price")
        )

        # Select batch_limit + 1 matchable event IDs to compute more_available deterministically.
        candidate_stmt = (
            select(UsageEvent.id)
            .select_from(UsageEvent)
            .join(lateral_price, text("true"))
            .where(*base_filters)
            .order_by(UsageEvent.occurred_at.desc(), UsageEvent.id.desc())
            .limit(batch_limit + 1)
        )
        candidate_ids = list(self.session.scalars(candidate_stmt).all())
        more_available = len(candidate_ids) > batch_limit
        batch_ids = candidate_ids[:batch_limit]

        updated_count = 0
        if batch_ids:
            # usage_events must appear only once in this statement. Joining it to itself let the
            # planner, working from stale statistics, pick a nested loop of batch x batch rows.
            effective_price_id = (
                select(ModelPrice.id)
                .where(
                    ModelPrice.workspace_id == UsageEvent.workspace_id,
                    ModelPrice.provider == UsageEvent.provider,
                    ModelPrice.model == UsageEvent.model,
                    ModelPrice.effective_from <= occurred_utc_date,
                )
                .order_by(ModelPrice.effective_from.desc())
                .limit(1)
                .correlate(UsageEvent)
                .scalar_subquery()
            )
            update_stmt = (
                update(UsageEvent)
                .where(
                    UsageEvent.workspace_id == self.workspace_id,
                    UsageEvent.id
                    == func.any(bindparam("batch_ids", batch_ids, type_=ARRAY(BigInteger))),
                    UsageEvent.cost_basis == "none",
                    ModelPrice.workspace_id == self.workspace_id,
                    ModelPrice.id == effective_price_id,
                )
                .values(
                    input_price_per_1m_usd=ModelPrice.input_per_1m_usd,
                    output_price_per_1m_usd=ModelPrice.output_per_1m_usd,
                    estimated_cost_usd=func.round(
                        (
                            cast(UsageEvent.input_tokens, Numeric) * ModelPrice.input_per_1m_usd
                            + cast(UsageEvent.output_tokens, Numeric) * ModelPrice.output_per_1m_usd
                        )
                        / cast(1_000_000, Numeric),
                        8,
                    ),
                    cost_basis="list_price",
                )
                .execution_options(synchronize_session=False)
            )
            result = self.session.execute(update_stmt)
            updated_count = int(result.rowcount or 0)

        # Remaining in-scope events without an effective price rule.
        no_price_exists = (
            ~select(ModelPrice.id)
            .where(
                ModelPrice.workspace_id == UsageEvent.workspace_id,
                ModelPrice.provider == UsageEvent.provider,
                ModelPrice.model == UsageEvent.model,
                ModelPrice.effective_from <= occurred_utc_date,
            )
            .exists()
        )
        skipped_count = int(
            self.session.scalar(
                select(func.count(UsageEvent.id)).where(*base_filters, no_price_exists)
            )
            or 0
        )

        return BackfillStats(
            updated=updated_count,
            skipped=skipped_count,
            more_available=more_available,
        )
