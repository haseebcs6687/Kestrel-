"""Workspace analytics HTTP endpoints (JWT authenticated, Admin or Viewer)."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.analytics.params import (
    AnalyticsFilters,
    BreakdownParams,
    CostAnomalyParams,
    TimeseriesParams,
    get_analytics_filters,
    get_breakdown_params,
    get_cost_anomaly_params,
    get_timeseries_params,
)
from app.modules.analytics.schemas import (
    BreakdownResponse,
    CostAnomaliesResponse,
    LatencyDistributionResponse,
    SummaryResponse,
    TimeseriesResponse,
)
from app.modules.analytics.service import (
    get_breakdown,
    get_cost_anomalies,
    get_latency_distribution,
    get_summary,
    get_timeseries,
)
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


@router.get(
    "/breakdown",
    response_model=BreakdownResponse,
    status_code=status.HTTP_200_OK,
    summary="Get top-K telemetry breakdown grouped by provider, model, or app",
)
def read_analytics_breakdown(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    params: Annotated[BreakdownParams, Depends(get_breakdown_params)],
) -> BreakdownResponse:
    """Return top grouped breakdown metrics scoped to caller's workspace."""
    return get_breakdown(db, workspace_id=current_user.workspace_id, params=params)


@router.get(
    "/latency-distribution",
    response_model=LatencyDistributionResponse,
    status_code=status.HTTP_200_OK,
    summary="Get fixed-edge latency distribution over successful requests",
)
def read_analytics_latency_distribution(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    filters: Annotated[AnalyticsFilters, Depends(get_analytics_filters)],
) -> LatencyDistributionResponse:
    """Return fixed-edge latency histogram over successful workspace requests."""
    return get_latency_distribution(db, workspace_id=current_user.workspace_id, filters=filters)


@router.get(
    "/cost-anomalies",
    response_model=CostAnomaliesResponse,
    status_code=status.HTTP_200_OK,
    summary="Detect daily per-application spend spikes above median baseline",
)
def read_analytics_cost_anomalies(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    params: Annotated[CostAnomalyParams, Depends(get_cost_anomaly_params)],
) -> CostAnomaliesResponse:
    """Detect daily app spend anomalies against trailing median baseline."""
    return get_cost_anomalies(db, workspace_id=current_user.workspace_id, params=params)
