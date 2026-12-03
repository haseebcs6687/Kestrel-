"""Business logic for workspace API key creation, limit enforcement, and revocation."""

import uuid
from datetime import UTC, datetime

import structlog
from sqlalchemy.orm import Session

from app.core.tenancy import lock_workspace
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.repository import ApiKeyRepository
from app.modules.api_keys.security import generate_api_key
from app.modules.audit import service as audit_service
from app.modules.auth.models import User

logger = structlog.get_logger()

MAX_ACTIVE_API_KEYS_PER_WORKSPACE = 20


class ApiKeyError(Exception):
    """Base exception for API key management errors."""


class ApiKeyNotFound(ApiKeyError):  # noqa: N818
    """Raised when an API key does not exist within the caller's workspace."""


class ApiKeyLimitError(ApiKeyError):
    """Raised when a workspace attempts to exceed 20 active API keys."""


def create_api_key(
    db: Session,
    *,
    actor_user: User,
    name: str,
) -> tuple[ApiKey, str]:
    """Create a new API key under a workspace row lock enforcing the 20-active-key limit."""
    lock_workspace(db, actor_user.workspace_id)

    repo = ApiKeyRepository(db, actor_user.workspace_id)
    if repo.count_active_keys() >= MAX_ACTIVE_API_KEYS_PER_WORKSPACE:
        db.rollback()
        raise ApiKeyLimitError("API key limit reached")

    full_key, key_prefix, key_hash = generate_api_key()
    api_key = ApiKey(
        workspace_id=actor_user.workspace_id,
        name=name,
        key_prefix=key_prefix,
        key_hash=key_hash,
        created_by_user_id=actor_user.id,
    )
    db.add(api_key)
    db.flush()

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="api_key.create",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="api_key",
        target_id=str(api_key.id),
        details={"name": name, "key_prefix": key_prefix},
    )
    logger.info(
        "api_key_created",
        api_key_id=str(api_key.id),
        key_prefix=key_prefix,
        workspace_id=str(actor_user.workspace_id),
    )
    db.commit()
    return api_key, full_key


def revoke_api_key(
    db: Session,
    *,
    actor_user: User,
    key_id: uuid.UUID,
) -> None:
    """Idempotently revoke an API key within the caller's workspace boundary."""
    repo = ApiKeyRepository(db, actor_user.workspace_id)
    api_key = repo.get_for_update(key_id)
    if api_key is None:
        raise ApiKeyNotFound("API key not found")

    if api_key.revoked_at is not None:
        return

    api_key.revoked_at = datetime.now(UTC)
    db.flush()

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="api_key.revoke",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="api_key",
        target_id=str(api_key.id),
        details={"name": api_key.name, "key_prefix": api_key.key_prefix},
    )
    logger.info(
        "api_key_revoked",
        api_key_id=str(api_key.id),
        key_prefix=api_key.key_prefix,
        workspace_id=str(actor_user.workspace_id),
    )
    db.commit()
