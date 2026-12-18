"""Workspace provider connections and health-check HTTP endpoints."""

import uuid
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.modules.auth.dependencies import AdminUser, CurrentUser
from app.modules.providers.schemas import (
    ProviderConnectionRead,
    ProviderCreate,
    ProviderHealthCheckRead,
    ProviderUpdate,
)
from app.modules.providers.service import (
    create_provider_connection,
    delete_provider_connection,
    list_provider_connections,
    list_provider_health_history,
    trigger_provider_check,
    update_provider_connection,
)

router = APIRouter(prefix="/providers", tags=["providers"])


def get_provider_http_client() -> httpx.Client | None:
    """Overridable dependency returning an httpx.Client for offline transport tests."""
    return None


@router.get(
    "",
    response_model=list[ProviderConnectionRead],
    status_code=status.HTTP_200_OK,
    summary="List workspace provider connections with latest health summary",
)
def read_providers(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
) -> list[ProviderConnectionRead]:
    """List configured provider connections for caller's workspace without returning secrets."""
    return list_provider_connections(db, workspace_id=current_user.workspace_id)


@router.post(
    "",
    response_model=ProviderConnectionRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a workspace provider connection (Admin only)",
)
def create_provider(
    payload: ProviderCreate,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ProviderConnectionRead:
    """Create a provider connection encrypting any supplied API key with Fernet."""
    return create_provider_connection(
        db,
        actor_user=admin_user,
        settings=settings,
        payload=payload,
    )


@router.patch(
    "/{provider_id}",
    response_model=ProviderConnectionRead,
    status_code=status.HTTP_200_OK,
    summary="Update provider settings, toggle enabled state, or rotate/clear key (Admin only)",
)
def update_provider(
    provider_id: uuid.UUID,
    payload: ProviderUpdate,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ProviderConnectionRead:
    """Update a workspace provider connection (returns 404 across tenants)."""
    return update_provider_connection(
        db,
        actor_user=admin_user,
        settings=settings,
        provider_id=provider_id,
        payload=payload,
    )


@router.delete(
    "/{provider_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a workspace provider connection (Admin only)",
)
def delete_provider(
    provider_id: uuid.UUID,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    """Delete a workspace provider connection and cascade its health checks."""
    delete_provider_connection(db, actor_user=admin_user, provider_id=provider_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{provider_id}/check",
    response_model=ProviderHealthCheckRead,
    status_code=status.HTTP_200_OK,
    summary="Run an on-demand health check for a provider connection (Admin only)",
)
def check_provider(
    provider_id: uuid.UUID,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    http_client: Annotated[httpx.Client | None, Depends(get_provider_http_client)],
) -> ProviderHealthCheckRead:
    """Probe the configured provider and persist the check result."""
    return trigger_provider_check(
        db,
        actor_user=admin_user,
        settings=settings,
        provider_id=provider_id,
        http_client=http_client,
    )


@router.get(
    "/{provider_id}/health",
    response_model=list[ProviderHealthCheckRead],
    status_code=status.HTTP_200_OK,
    summary="List recent health check history for a provider connection",
)
def read_provider_health_history(
    provider_id: uuid.UUID,
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[ProviderHealthCheckRead]:
    """Return recent health checks for a workspace provider connection."""
    return list_provider_health_history(
        db,
        workspace_id=current_user.workspace_id,
        provider_id=provider_id,
        limit=limit,
    )
