"""Workspace-scoped repository for provider connections and health-check history."""

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.tenancy import WorkspaceScopedRepository
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck


class ProviderRepository(WorkspaceScopedRepository):
    """Tenant-isolated data access for provider connections and probe history."""

    def __init__(self, session: Session, workspace_id: uuid.UUID) -> None:
        super().__init__(session=session, workspace_id=workspace_id)

    def _latest_health_subquery(self):
        ranked = (
            select(
                ProviderHealthCheck.provider_connection_id.label("conn_id"),
                ProviderHealthCheck.status.label("status"),
                ProviderHealthCheck.checked_at.label("checked_at"),
                ProviderHealthCheck.latency_ms.label("latency_ms"),
                ProviderHealthCheck.error_type.label("error_type"),
                func.row_number()
                .over(
                    partition_by=ProviderHealthCheck.provider_connection_id,
                    order_by=(
                        ProviderHealthCheck.checked_at.desc(),
                        ProviderHealthCheck.id.desc(),
                    ),
                )
                .label("rn"),
            )
            .where(ProviderHealthCheck.workspace_id == self.workspace_id)
            .subquery()
        )
        return select(ranked).where(ranked.c.rn == 1).subquery()

    def list_with_latest_health(
        self,
    ) -> Sequence[tuple[ProviderConnection, str | None, object | None, int | None, str | None]]:
        """List workspace provider connections with their most recent health probe summary."""
        latest = self._latest_health_subquery()
        stmt = self.scope(
            select(
                ProviderConnection,
                latest.c.status,
                latest.c.checked_at,
                latest.c.latency_ms,
                latest.c.error_type,
            ).outerjoin(latest, latest.c.conn_id == ProviderConnection.id),
            ProviderConnection,
        ).order_by(ProviderConnection.name.asc(), ProviderConnection.id.asc())
        return self.session.execute(stmt).all()  # type: ignore[return-value]

    def get_with_latest_health(
        self, connection_id: uuid.UUID
    ) -> tuple[ProviderConnection, str | None, object | None, int | None, str | None] | None:
        """Fetch one workspace provider connection and its latest health check summary."""
        latest = self._latest_health_subquery()
        stmt = self.scope(
            select(
                ProviderConnection,
                latest.c.status,
                latest.c.checked_at,
                latest.c.latency_ms,
                latest.c.error_type,
            ).outerjoin(latest, latest.c.conn_id == ProviderConnection.id),
            ProviderConnection,
        ).where(ProviderConnection.id == connection_id)
        return self.session.execute(stmt).one_or_none()  # type: ignore[return-value]

    def get_connection(
        self, connection_id: uuid.UUID, *, for_update: bool = False
    ) -> ProviderConnection | None:
        """Fetch a single workspace-scoped provider connection."""
        stmt = self.scope(select(ProviderConnection), ProviderConnection).where(
            ProviderConnection.id == connection_id
        )
        if for_update:
            stmt = stmt.with_for_update()
        return self.session.scalars(stmt).one_or_none()

    def list_health_checks(
        self, connection_id: uuid.UUID, *, limit: int = 20
    ) -> Sequence[ProviderHealthCheck]:
        """Return recent health checks for a workspace provider connection ordered newest first."""
        stmt = (
            self.scope(select(ProviderHealthCheck), ProviderHealthCheck)
            .where(ProviderHealthCheck.provider_connection_id == connection_id)
            .order_by(ProviderHealthCheck.checked_at.desc(), ProviderHealthCheck.id.desc())
            .limit(limit)
        )
        return self.session.scalars(stmt).all()
