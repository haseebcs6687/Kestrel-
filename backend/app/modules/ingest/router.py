"""Telemetry ingestion HTTP endpoint authenticated solely by API key."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.api_keys.dependencies import ActiveApiKeyPrincipal
from app.modules.ingest.schemas import (
    IngestEventCreatedResponse,
    IngestEventDuplicateResponse,
    IngestEventRequest,
)
from app.modules.ingest.service import ingest_event

router = APIRouter(prefix="/ingest", tags=["ingest"])


@router.post(
    "/events",
    response_model=IngestEventCreatedResponse,
    responses={
        200: {"model": IngestEventDuplicateResponse, "description": "Duplicate idempotency key"},
        201: {"model": IngestEventCreatedResponse, "description": "Event ingested"},
    },
    status_code=status.HTTP_201_CREATED,
    summary="Ingest a single LLM telemetry usage event via X-API-Key",
)
def ingest_telemetry_event(
    payload: IngestEventRequest,
    principal: ActiveApiKeyPrincipal,
    db: Annotated[Session, Depends(get_db)],
) -> IngestEventCreatedResponse | JSONResponse:
    """Validate and idempotently persist an LLM telemetry event for the API key's workspace."""
    inserted_id = ingest_event(
        db=db,
        workspace_id=principal.workspace_id,
        payload=payload,
    )
    if inserted_id is None:
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={"status": "duplicate"},
        )
    return IngestEventCreatedResponse(status="created", id=inserted_id)
