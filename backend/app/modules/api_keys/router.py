"""Administrative API key management endpoints (Admin only, JWT auth)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.api_keys.repository import ApiKeyRepository
from app.modules.api_keys.schemas import ApiKeyCreatedResponse, ApiKeyRead, CreateApiKeyRequest
from app.modules.api_keys.service import create_api_key, revoke_api_key
from app.modules.auth.dependencies import AdminUser

router = APIRouter(prefix="/api-keys", tags=["api-keys"])


@router.post(
    "",
    response_model=ApiKeyCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Issue a new workspace API key (Admin only)",
)
def issue_api_key(
    payload: CreateApiKeyRequest,
    response: Response,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> ApiKeyCreatedResponse:
    """Create a new API key and return the full secret key once with no-store caching."""
    api_key, full_key = create_api_key(db=db, actor_user=admin_user, name=payload.name)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return ApiKeyCreatedResponse(
        id=api_key.id,
        name=api_key.name,
        key_prefix=api_key.key_prefix,
        key=full_key,
        created_at=api_key.created_at,
    )


@router.get(
    "",
    response_model=list[ApiKeyRead],
    status_code=status.HTTP_200_OK,
    summary="List API keys in caller's workspace (Admin only)",
)
def list_api_keys(
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> list[ApiKeyRead]:
    """List workspace API keys ordered newest first without returning raw secrets or hashes."""
    repo = ApiKeyRepository(session=db, workspace_id=admin_user.workspace_id)
    keys = repo.list_keys()
    return [ApiKeyRead.model_validate(k) for k in keys]


@router.post(
    "/{key_id}/revoke",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke an API key idempotently (Admin only)",
)
def revoke_workspace_api_key(
    key_id: uuid.UUID,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    """Revoke the specified API key if active; returns 204 if already revoked."""
    revoke_api_key(db=db, actor_user=admin_user, key_id=key_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
