"""FastAPI dependency for authenticating telemetry ingestion requests via X-API-Key."""

import uuid
from dataclasses import dataclass
from typing import Annotated

import structlog
from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.api_keys.repository import get_active_api_key_by_hash, touch_api_key_last_used
from app.modules.api_keys.security import API_KEY_PREFIX, MAX_API_KEY_LENGTH, hash_api_key

logger = structlog.get_logger()


@dataclass(frozen=True)
class ApiKeyPrincipal:
    """Authenticated API key identity bound to a workspace."""

    api_key_id: uuid.UUID
    workspace_id: uuid.UUID


def _reject_api_key(reason: str) -> HTTPException:
    """Emit structured rejection log (reason only, never the key) and return identical 401."""
    logger.warning("api_key_rejected", reason=reason)
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid API key",
        headers={"WWW-Authenticate": "ApiKey"},
    )


def get_api_key_principal(
    db: Annotated[Session, Depends(get_db)],
    x_api_key: Annotated[str | None, Header(alias="X-API-Key")] = None,
) -> ApiKeyPrincipal:
    """Validate X-API-Key header, verify non-revoked SHA-256 hash, and throttle last_used_at."""
    if not x_api_key:
        raise _reject_api_key("missing")

    if not x_api_key.startswith(API_KEY_PREFIX) or len(x_api_key) > MAX_API_KEY_LENGTH:
        raise _reject_api_key("malformed")

    key_hash = hash_api_key(x_api_key)
    api_key = get_active_api_key_by_hash(db, key_hash)
    if api_key is None:
        raise _reject_api_key("unknown_or_revoked")

    touch_api_key_last_used(db, api_key.id)
    return ApiKeyPrincipal(api_key_id=api_key.id, workspace_id=api_key.workspace_id)


ActiveApiKeyPrincipal = Annotated[ApiKeyPrincipal, Depends(get_api_key_principal)]
