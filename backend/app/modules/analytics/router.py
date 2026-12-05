"""Workspace analytics HTTP endpoints (JWT authenticated, Admin or Viewer)."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.analytics.params import (
    AnalyticsFilters,
    TimeseriesParams,
    get_analytics_filters,
    get_timeseries_params,
)
from app.modules.analytics.schemas import SummaryResponse, TimeseriesResponse
from app.modules.analytics.service import get_summary, get_timeseries
from app.modules.auth.dependencies import CurrentUser

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get(
    "/summary",
    response_model=SummaryResponse,
    status_code=status.HTTP_200_OK,
    summary="Get workspace analytics summary compared against prior period",
)
def read_analytics_summary(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    filters: Annotated[AnalyticsFilters, Depends(get_analytics_filters)],
) -> SummaryResponse:
    """Return current and prior period KPI metrics for the caller's workspace."""
    return get_summary(db, workspace_id=current_user.workspace_id, filters=filters)


@router.get(
    "/timeseries",
    response_model=TimeseriesResponse,
    status_code=status.HTTP_200_OK,
    summary="Get UTC-aligned zero-filled hourly or daily usage timeseries",
)
def read_analytics_timeseries(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    params: Annotated[TimeseriesParams, Depends(get_timeseries_params)],
) -> TimeseriesResponse:
    """Return zero-filled UTC timeseries buckets for the caller's workspace."""
    return get_timeseries(db, workspace_id=current_user.workspace_id, params=params)
