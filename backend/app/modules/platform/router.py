"""Platform routing definitions for liveness, readiness, and Prometheus metrics."""

import hmac
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, Header, Response, status
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db
from app.core.metrics import KESTREL_REGISTRY
from app.modules.platform.schemas import HealthResponse, ReadyChecks, ReadyResponse

router = APIRouter(tags=["platform"])
logger = structlog.get_logger("kestrel.platform")


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness probe indicating application process is running."""
    return HealthResponse(status="ok")


@router.get(
    "/health/ready",
    response_model=ReadyResponse,
    responses={503: {"model": ReadyResponse}},
)
def health_ready(db: Annotated[Session, Depends(get_db)]) -> ReadyResponse | JSONResponse:
    """Readiness probe verifying operational connectivity to backing datastores."""
    try:
        db.execute(text("SELECT 1"))
        return ReadyResponse(status="ready", checks=ReadyChecks(database="ok"))
    except Exception as exc:
        logger.warning(
            "database_readiness_check_failed",
            error_class=exc.__class__.__name__,
            message="Database connectivity check failed",
        )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "unavailable", "checks": {"database": "fail"}},
        )


@router.get("/metrics", include_in_schema=False)
def metrics(
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
) -> Response:
    """Expose low-cardinality Prometheus metrics, protected by bearer token if configured."""
    expected_secret = settings.metrics_auth_token
    if expected_secret is not None:
        expected_value = expected_secret.get_secret_value()
        if not authorization or not authorization.startswith("Bearer "):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "Metrics authentication required"},
                headers={"WWW-Authenticate": "Bearer"},
            )
        presented = authorization.removeprefix("Bearer ").strip()
        if not hmac.compare_digest(presented.encode("utf-8"), expected_value.encode("utf-8")):
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content={"detail": "Invalid metrics authentication token"},
            )

    payload = generate_latest(KESTREL_REGISTRY)
    return Response(
        content=payload,
        media_type=CONTENT_TYPE_LATEST,
        headers={"Cache-Control": "no-store"},
    )
