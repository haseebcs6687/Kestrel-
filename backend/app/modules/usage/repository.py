"""Workspace-scoped repository for querying usage telemetry events (ADR-022)."""

from collections.abc import Sequence

from sqlalchemy import select

from app.core.tenancy import WorkspaceScopedRepository
from app.modules.usage.models import UsageEvent


class UsageEventRepository(WorkspaceScopedRepository):
    """Tenant-isolated repository for retrieving workspace usage events."""

    def list_events(
        self,
        *,
        limit: int = 50,
        offset: int = 0,
        status: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        app_name: str | None = None,
    ) -> Sequence[UsageEvent]:
        """List workspace usage events ordered newest first by (occurred_at DESC, id DESC)."""
        stmt = self.scope(select(UsageEvent), UsageEvent)
        if status is not None:
            stmt = stmt.where(UsageEvent.status == status)
        if provider is not None:
            stmt = stmt.where(UsageEvent.provider == provider)
        if model is not None:
            stmt = stmt.where(UsageEvent.model == model)
        if app_name is not None:
            stmt = stmt.where(UsageEvent.app_name == app_name)

        stmt = stmt.order_by(UsageEvent.occurred_at.desc(), UsageEvent.id.desc())
        stmt = stmt.limit(limit).offset(offset)
        return self.session.scalars(stmt).all()
