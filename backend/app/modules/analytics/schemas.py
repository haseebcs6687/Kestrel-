"""Pydantic response schemas for workspace analytics endpoints."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class AnalyticsPeriod(BaseModel):
    """UTC half-open period bounds [from, to)."""

    model_config = ConfigDict(populate_by_name=True)

    from_ts: datetime = Field(alias="from", serialization_alias="from")
    to_ts: datetime = Field(alias="to", serialization_alias="to")


class AnalyticsFilterEcho(BaseModel):
    """Echo of active exact-match telemetry filters."""

    provider: str | None
    model: str | None
    app_name: str | None


class SummaryMetrics(BaseModel):
    """Aggregated telemetry, cost, coverage, and success-only latency metrics."""

    requests: int
    errors: int
    error_rate: float
    input_tokens: int
    output_tokens: int
    total_tokens: int
    measured_total_tokens: int
    estimated_total_tokens: int
    estimated_cost_usd: str
    priced_requests: int
    unpriced_requests: int
    cost_coverage: float | None
    avg_latency_ms: float | None
    p50_latency_ms: float | None
    p95_latency_ms: float | None
    p99_latency_ms: float | None


class SummaryResponse(BaseModel):
    """Current vs previous equal-length period comparison response."""

    period: AnalyticsPeriod
    current: SummaryMetrics
    previous: SummaryMetrics
    filters: AnalyticsFilterEcho


class TimeseriesPoint(BaseModel):
    """Single zero-filled UTC bucket in a timeseries response."""

    bucket_start: datetime
    partial: bool
    requests: int
    errors: int
    error_rate: float
    input_tokens: int
    output_tokens: int
    total_tokens: int
    estimated_cost_usd: str
    priced_requests: int
    avg_latency_ms: float | None
    p50_latency_ms: float | None
    p95_latency_ms: float | None
    p99_latency_ms: float | None


class TimeseriesResponse(BaseModel):
    """Timeseries bucket sequence ordered chronologically in UTC."""

    interval: Literal["hour", "day"]
    points: list[TimeseriesPoint]
