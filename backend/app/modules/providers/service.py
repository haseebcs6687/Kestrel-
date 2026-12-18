"""Business logic for provider credential lifecycle, health checks, and worker cycles."""

import uuid
from datetime import datetime
from typing import cast

import httpx
import structlog
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.metrics import record_provider_health_check
from app.modules.audit import service as audit_service
from app.modules.auth.models import User
from app.modules.providers.adapters import (
    DEFAULT_GEMINI_BASE_URL,
    DEFAULT_OLLAMA_BASE_URL,
    ProbeResult,
    probe_provider,
)
from app.modules.providers.crypto import (
    ProviderCredentialsKeyError,
    decrypt_api_key,
    encrypt_api_key,
)
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck
from app.modules.providers.repository import ProviderRepository
from app.modules.providers.schemas import (
    HealthStatusLiteral,
    LatestHealthStatusLiteral,
    ProviderConnectionRead,
    ProviderCreate,
    ProviderHealthCheckRead,
    ProviderTypeLiteral,
    ProviderUpdate,
)

logger = structlog.get_logger()


class ProviderError(Exception):
    """Base domain exception for provider management."""


class ProviderNotFoundError(ProviderError):
    """Raised when a provider connection is missing or belongs to another workspace."""


class DuplicateProviderError(ProviderError):
    """Raised when a provider name already exists in the workspace."""


def _to_connection_read(
    conn: ProviderConnection,
    latest_status: str | None = None,
    last_checked_at: object | None = None,
    latest_latency_ms: int | None = None,
    latest_error_type: str | None = None,
) -> ProviderConnectionRead:
    status_val: LatestHealthStatusLiteral = (
        cast(LatestHealthStatusLiteral, latest_status)
        if latest_status in ("healthy", "degraded", "unhealthy")
        else "unchecked"
    )
    return ProviderConnectionRead(
        id=conn.id,
        name=conn.name,
        provider_type=cast(ProviderTypeLiteral, conn.provider_type),
        base_url=conn.base_url,
        default_model=conn.default_model,
        has_api_key=conn.has_api_key,
        is_enabled=conn.is_enabled,
        created_by_user_id=conn.created_by_user_id,
        created_at=conn.created_at,
        updated_at=conn.updated_at,
        latest_status=status_val,
        last_checked_at=cast(datetime | None, last_checked_at),
        latest_latency_ms=latest_latency_ms,
        latest_error_type=latest_error_type,
    )


def list_provider_connections(
    db: Session, *, workspace_id: uuid.UUID
) -> list[ProviderConnectionRead]:
    """List workspace provider connections with latest health summaries (never returns keys)."""
    repo = ProviderRepository(db, workspace_id)
    rows = repo.list_with_latest_health()
    return [
        _to_connection_read(conn, status_val, checked_at, latency_ms, error_type)
        for conn, status_val, checked_at, latency_ms, error_type in rows
    ]


def create_provider_connection(
    db: Session,
    *,
    actor_user: User,
    settings: Settings,
    payload: ProviderCreate,
) -> ProviderConnectionRead:
    """Create a workspace provider connection encrypting any provided API key via Fernet."""
    encrypted_key: bytes | None = None
    if payload.api_key is not None:
        raw_secret = payload.api_key.get_secret_value()
        if raw_secret:
            encrypted_key = encrypt_api_key(raw_secret, settings.provider_credentials_key)

    conn = ProviderConnection(
        workspace_id=actor_user.workspace_id,
        name=payload.name,
        provider_type=payload.provider_type,
        base_url=payload.base_url,
        default_model=payload.default_model,
        encrypted_api_key=encrypted_key,
        is_enabled=payload.is_enabled,
        created_by_user_id=actor_user.id,
    )
    db.add(conn)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        orig = str(exc.orig).lower() if exc.orig else ""
        if "uq_provider_connections_workspace_name" in orig:
            raise DuplicateProviderError("Provider name already exists") from None
        raise

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="provider.create",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="provider_connection",
        target_id=str(conn.id),
        details={
            "name": conn.name,
            "provider_type": conn.provider_type,
            "has_api_key": conn.has_api_key,
            "is_enabled": conn.is_enabled,
        },
    )
    logger.info(
        "provider_connection_created",
        provider_connection_id=str(conn.id),
        provider_type=conn.provider_type,
        has_api_key=conn.has_api_key,
        workspace_id=str(actor_user.workspace_id),
    )
    db.commit()
    db.refresh(conn)
    return _to_connection_read(conn)


def update_provider_connection(
    db: Session,
    *,
    actor_user: User,
    settings: Settings,
    provider_id: uuid.UUID,
    payload: ProviderUpdate,
) -> ProviderConnectionRead:
    """Update provider metadata, toggle enabled flag, or rotate/clear encrypted API key."""
    repo = ProviderRepository(db, actor_user.workspace_id)
    conn = repo.get_connection(provider_id, for_update=True)
    if conn is None:
        raise ProviderNotFoundError("Provider connection not found")

    updated_fields: list[str] = []

    if "name" in payload.model_fields_set and payload.name is not None:
        conn.name = payload.name
        updated_fields.append("name")

    if "base_url" in payload.model_fields_set:
        if payload.base_url is None:
            if conn.provider_type == "openai_compatible":
                raise RequestValidationError(
                    [
                        {
                            "type": "value_error",
                            "loc": ["body", "base_url"],
                            "msg": "base_url is required for openai_compatible providers",
                        }
                    ]
                )
            conn.base_url = (
                DEFAULT_GEMINI_BASE_URL
                if conn.provider_type == "gemini"
                else DEFAULT_OLLAMA_BASE_URL
            )
        else:
            conn.base_url = payload.base_url
        updated_fields.append("base_url")

    if "default_model" in payload.model_fields_set:
        conn.default_model = payload.default_model
        updated_fields.append("default_model")

    if "is_enabled" in payload.model_fields_set and payload.is_enabled is not None:
        conn.is_enabled = payload.is_enabled
        updated_fields.append("is_enabled")

    if payload.clear_api_key or ("api_key" in payload.model_fields_set and payload.api_key is None):
        conn.encrypted_api_key = None
        updated_fields.append("credentials_cleared")
    elif payload.api_key is not None:
        raw_secret = payload.api_key.get_secret_value()
        if raw_secret:
            conn.encrypted_api_key = encrypt_api_key(raw_secret, settings.provider_credentials_key)
            updated_fields.append("credentials_rotated")

    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        orig = str(exc.orig).lower() if exc.orig else ""
        if "uq_provider_connections_workspace_name" in orig:
            raise DuplicateProviderError("Provider name already exists") from None
        raise

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="provider.update",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="provider_connection",
        target_id=str(conn.id),
        details={
            "updated_fields": updated_fields,
            "has_api_key": conn.has_api_key,
            "is_enabled": conn.is_enabled,
        },
    )
    logger.info(
        "provider_connection_updated",
        provider_connection_id=str(conn.id),
        updated_fields=updated_fields,
        workspace_id=str(actor_user.workspace_id),
    )
    db.commit()

    joined = repo.get_with_latest_health(provider_id)
    if joined is None:
        raise ProviderNotFoundError("Provider connection not found")
    c, status_val, checked_at, latency_ms, error_type = joined
    return _to_connection_read(c, status_val, checked_at, latency_ms, error_type)


def delete_provider_connection(
    db: Session,
    *,
    actor_user: User,
    provider_id: uuid.UUID,
) -> None:
    """Delete a workspace provider connection and cascade its health checks."""
    repo = ProviderRepository(db, actor_user.workspace_id)
    conn = repo.get_connection(provider_id, for_update=True)
    if conn is None:
        raise ProviderNotFoundError("Provider connection not found")

    details = {"name": conn.name, "provider_type": conn.provider_type}
    db.delete(conn)
    db.flush()

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="provider.delete",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="provider_connection",
        target_id=str(provider_id),
        details=details,
    )
    logger.info(
        "provider_connection_deleted",
        provider_connection_id=str(provider_id),
        workspace_id=str(actor_user.workspace_id),
    )
    db.commit()


def execute_provider_probe_for_connection(
    db: Session,
    *,
    conn: ProviderConnection,
    settings: Settings,
    actor_user: User | None = None,
    http_client: httpx.Client | None = None,
    fail_closed_on_key_error: bool = True,
) -> ProviderHealthCheck:
    """Run one probe against a loaded ProviderConnection and persist its ProviderHealthCheck."""
    api_key: str | None = None
    probe_result: ProbeResult | None = None

    if conn.encrypted_api_key is not None:
        try:
            api_key = decrypt_api_key(conn.encrypted_api_key, settings.provider_credentials_key)
        except ProviderCredentialsKeyError:
            if fail_closed_on_key_error:
                raise
            probe_result = ProbeResult(
                status="unhealthy",
                latency_ms=None,
                error_type="credentials_key_error",
            )

    if probe_result is None:
        probe_result = probe_provider(
            provider_type=conn.provider_type,
            base_url=conn.base_url,
            default_model=conn.default_model,
            api_key=api_key,
            timeout_seconds=settings.health_check_timeout_seconds,
            http_client=http_client,
        )

    check = ProviderHealthCheck(
        workspace_id=conn.workspace_id,
        provider_connection_id=conn.id,
        status=probe_result.status,
        latency_ms=probe_result.latency_ms,
        error_type=probe_result.error_type,
    )
    db.add(check)
    db.flush()

    if actor_user is not None:
        audit_service.record(
            db,
            workspace_id=conn.workspace_id,
            action="provider.check",
            actor_type="user",
            actor_user_id=actor_user.id,
            target_type="provider_connection",
            target_id=str(conn.id),
            details={
                "name": conn.name,
                "provider_type": conn.provider_type,
                "status": check.status,
                "latency_ms": check.latency_ms,
                "error_type": check.error_type,
            },
        )

    logger.info(
        "provider_health_check_recorded",
        provider_connection_id=str(conn.id),
        provider_type=conn.provider_type,
        status=check.status,
        latency_ms=check.latency_ms,
        error_type=check.error_type,
        workspace_id=str(conn.workspace_id),
    )
    db.commit()
    db.refresh(check)
    record_provider_health_check(provider_type=conn.provider_type, status=check.status)
    return check


def trigger_provider_check(
    db: Session,
    *,
    actor_user: User,
    settings: Settings,
    provider_id: uuid.UUID,
    http_client: httpx.Client | None = None,
) -> ProviderHealthCheckRead:
    """Admin-triggered manual provider probe validating workspace ownership first."""
    repo = ProviderRepository(db, actor_user.workspace_id)
    conn = repo.get_connection(provider_id)
    if conn is None:
        raise ProviderNotFoundError("Provider connection not found")

    check = execute_provider_probe_for_connection(
        db,
        conn=conn,
        settings=settings,
        actor_user=actor_user,
        http_client=http_client,
        fail_closed_on_key_error=True,
    )
    return ProviderHealthCheckRead(
        id=check.id,
        provider_connection_id=check.provider_connection_id,
        status=cast(HealthStatusLiteral, check.status),
        latency_ms=check.latency_ms,
        error_type=check.error_type,
        checked_at=check.checked_at,
    )


def list_provider_health_history(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    provider_id: uuid.UUID,
    limit: int = 20,
) -> list[ProviderHealthCheckRead]:
    """List recent health checks for a workspace provider connection (404 if cross-tenant)."""
    repo = ProviderRepository(db, workspace_id)
    conn = repo.get_connection(provider_id)
    if conn is None:
        raise ProviderNotFoundError("Provider connection not found")

    checks = repo.list_health_checks(provider_id, limit=limit)
    return [ProviderHealthCheckRead.model_validate(c) for c in checks]
