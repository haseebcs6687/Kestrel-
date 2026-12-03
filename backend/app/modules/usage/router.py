"""Usage event feed endpoints (JWT authenticated, Admin or Viewer)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.auth.dependencies import CurrentUser
from app.modules.usage.repository import UsageEventRepository
from app.modules.usage.schemas import UsageEventRead

router = APIRouter(prefix="/usage", tags=["usage"])


@router.get(
    "/events",
    response_model=list[UsageEventRead],
    status_code=status.HTTP_200_OK,
    summary="List recent usage telemetry events for caller's workspace",
)
def list_usage_events(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    event_status: Annotated[str | None, Query(alias="status", max_length=16)] = None,
    provider: Annotated[str | None, Query(max_length=64)] = None,
    model: Annotated[str | None, Query(max_length=128)] = None,
    app_name: Annotated[str | None, Query(max_length=120)] = None,
) -> list[UsageEventRead]:
    """Retrieve paginated, filterable usage events scoped to the authenticated user's workspace."""
    repo = UsageEventRepository(session=db, workspace_id=current_user.workspace_id)
    events = repo.list_events(
        limit=limit,
        offset=offset,
        status=event_status,
        provider=provider,
        model=model,
        app_name=app_name,
    )
    return [UsageEventRead.model_validate(e) for e in events]
