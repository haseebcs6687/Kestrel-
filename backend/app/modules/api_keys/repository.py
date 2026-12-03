"""Workspace-scoped API key repository and auth lookup helpers."""

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from app.core.tenancy import WorkspaceScopedRepository
from app.modules.api_keys.models import ApiKey


class ApiKeyRepository(WorkspaceScopedRepository):
    """Tenant-isolated repository for managing workspace API keys (ADR-022)."""

    def get(self, key_id: uuid.UUID) -> ApiKey | None:
        """Retrieve an API key by ID within the current workspace."""
        stmt = self.scope(select(ApiKey), ApiKey).where(ApiKey.id == key_id)
        return self.session.scalar(stmt)

    def get_for_update(self, key_id: uuid.UUID) -> ApiKey | None:
        """Retrieve an API key with an exclusive row lock within the current workspace."""
        stmt = self.scope(select(ApiKey), ApiKey).where(ApiKey.id == key_id).with_for_update()
        return self.session.scalar(stmt)

    def list_keys(self) -> Sequence[ApiKey]:
        """List all API keys in the current workspace ordered newest first."""
        stmt = self.scope(select(ApiKey), ApiKey).order_by(
            ApiKey.created_at.desc(), ApiKey.id.desc()
        )
        return self.session.scalars(stmt).all()

    def count_active_keys(self) -> int:
        """Count non-revoked API keys in the current workspace."""
        stmt = (
            select(func.count())
            .select_from(ApiKey)
            .where(
                ApiKey.workspace_id == self.workspace_id,
                ApiKey.revoked_at.is_(None),
            )
        )
        return self.session.scalar(stmt) or 0


# Unscoped Lookup (ADR-022 / ADR-032 Exception)
# Justification: During telemetry ingestion, the workspace boundary is derived
# exclusively from the presented API key's SHA-256 hash.


def get_active_api_key_by_hash(session: Session, key_hash: str) -> ApiKey | None:
    """Resolve an active (non-revoked) API key record by SHA-256 hex digest."""
    stmt = select(ApiKey).where(ApiKey.key_hash == key_hash, ApiKey.revoked_at.is_(None))
    return session.scalar(stmt)


def touch_api_key_last_used(session: Session, api_key_id: uuid.UUID) -> None:
    """Throttled update of last_used_at (at most once per minute) within current transaction."""
    one_minute_ago = func.now() - text("interval '1 minute'")
    stmt = (
        update(ApiKey)
        .where(
            ApiKey.id == api_key_id,
            (ApiKey.last_used_at.is_(None)) | (ApiKey.last_used_at < one_minute_ago),
        )
        .values(last_used_at=func.now())
    )
    session.execute(stmt)
