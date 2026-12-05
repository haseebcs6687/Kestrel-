"""Pydantic response schemas for workspace analytics endpoints."""

from datetime import date, datetime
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


class BreakdownItem(BaseModel):
    """Aggregated group metrics returned by the breakdown endpoint."""

    provider: str | None
    model: str | None
    app_name: str | None
    requests: int
    errors: int
    error_rate: float
    total_tokens: int
    estimated_cost_usd: str
    priced_requests: int
    avg_latency_ms: float | None
    p50_latency_ms: float | None
    p95_latency_ms: float | None
    share_of_requests: float


class BreakdownResponse(BaseModel):
    """Top-K breakdown response across provider, (provider, model), or app_name."""

    by: Literal["provider", "model", "app"]
    total_groups: int
    items: list[BreakdownItem]


class LatencyBucket(BaseModel):
    """Histogram bucket [lower_ms, upper_ms) of successful request latency."""

    lower_ms: int
    upper_ms: int | None
    count: int


class LatencyDistributionResponse(BaseModel):
    """Fixed-edge latency histogram over successful requests in the range."""

    unit: Literal["ms"] = "ms"
    successful_requests: int
    buckets: list[LatencyBucket]


class CostAnomalyParametersEcho(BaseModel):
    """Effective detection parameters echoed by the cost-anomalies endpoint."""

    factor: float
    min_cost_usd: str
    baseline_days: int


class CostAnomalyItem(BaseModel):
    """Single flagged (UTC day, app_name) spend anomaly entry."""

    day: date
    app_name: str
    cost_usd: str
    baseline_usd: str
    ratio: float | None
    requests: int


class CostAnomaliesResponse(BaseModel):
    """Detected daily application spend anomalies relative to trailing baseline median."""

    parameters: CostAnomalyParametersEcho
    note: str = "Costs are estimates at list price"
    unpriced_requests: int
    anomalies: list[CostAnomalyItem]
