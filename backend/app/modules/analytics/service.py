"""Analytics aggregation service formatting metrics cleanly without float money arithmetic."""

import uuid
from datetime import UTC
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.modules.analytics.params import AnalyticsFilters, TimeseriesParams
from app.modules.analytics.queries import fetch_summary_periods, fetch_timeseries_buckets
from app.modules.analytics.schemas import (
    AnalyticsFilterEcho,
    AnalyticsPeriod,
    SummaryMetrics,
    SummaryResponse,
    TimeseriesPoint,
    TimeseriesResponse,
)
from app.modules.pricing.cost import format_usd


def _round_rate(numerator: int, denominator: int) -> float:
    return round(numerator / denominator, 4)


def _opt_latency(value: Decimal | None) -> float | None:
    if value is None:
        return None
    return round(float(value), 1)


def _format_summary_metrics(row: dict[str, Any] | None) -> SummaryMetrics:
    if row is None or int(row["requests"]) == 0:
        return SummaryMetrics(
            requests=0,
            errors=0,
            error_rate=0.0,
            input_tokens=0,
            output_tokens=0,
            total_tokens=0,
            measured_total_tokens=0,
            estimated_total_tokens=0,
            estimated_cost_usd=format_usd(Decimal("0")) or "0.00000000",
            priced_requests=0,
            unpriced_requests=0,
            cost_coverage=None,
            avg_latency_ms=None,
            p50_latency_ms=None,
            p95_latency_ms=None,
            p99_latency_ms=None,
        )

    requests = int(row["requests"])
    errors = int(row["errors"])
    priced = int(row["priced_requests"])
    unpriced = int(row["unpriced_requests"])
    cost_decimal = row["estimated_cost_usd"]
    if not isinstance(cost_decimal, Decimal):
        cost_decimal = Decimal(str(cost_decimal))

    return SummaryMetrics(
        requests=requests,
        errors=errors,
        error_rate=_round_rate(errors, requests),
        input_tokens=int(row["input_tokens"]),
        output_tokens=int(row["output_tokens"]),
        total_tokens=int(row["total_tokens"]),
        measured_total_tokens=int(row["measured_total_tokens"]),
        estimated_total_tokens=int(row["estimated_total_tokens"]),
        estimated_cost_usd=format_usd(cost_decimal) or "0.00000000",
        priced_requests=priced,
        unpriced_requests=unpriced,
        cost_coverage=_round_rate(priced, requests),
        avg_latency_ms=_opt_latency(row["avg_latency_ms"]),
        p50_latency_ms=_opt_latency(row["p50_latency_ms"]),
        p95_latency_ms=_opt_latency(row["p95_latency_ms"]),
        p99_latency_ms=_opt_latency(row["p99_latency_ms"]),
    )


def get_summary(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    filters: AnalyticsFilters,
) -> SummaryResponse:
    """Return current and previous equal-length period usage and cost summaries."""
    span = filters.to_ts - filters.from_ts
    prev_from_ts = filters.from_ts - span
    by_period = fetch_summary_periods(
        db,
        workspace_id=workspace_id,
        prev_from_ts=prev_from_ts,
        from_ts=filters.from_ts,
        to_ts=filters.to_ts,
        provider=filters.provider,
        model=filters.model,
        app_name=filters.app_name,
    )

    return SummaryResponse(
        period=AnalyticsPeriod(**{"from": filters.from_ts, "to": filters.to_ts}),
        current=_format_summary_metrics(by_period.get(True)),
        previous=_format_summary_metrics(by_period.get(False)),
        filters=AnalyticsFilterEcho(
            provider=filters.provider,
            model=filters.model,
            app_name=filters.app_name,
        ),
    )


def get_timeseries(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    params: TimeseriesParams,
) -> TimeseriesResponse:
    """Return UTC-aligned zero-filled timeseries buckets."""
    rows = fetch_timeseries_buckets(
        db,
        workspace_id=workspace_id,
        from_ts=params.from_ts,
        to_ts=params.to_ts,
        interval=params.interval,
        provider=params.provider,
        model=params.model,
        app_name=params.app_name,
    )

    points: list[TimeseriesPoint] = []
    for row in rows:
        requests = int(row["requests"])
        errors = int(row["errors"])
        cost_decimal = row["estimated_cost_usd"]
        if not isinstance(cost_decimal, Decimal):
            cost_decimal = Decimal(str(cost_decimal))

        points.append(
            TimeseriesPoint(
                bucket_start=row["bucket_start"].astimezone(UTC),
                partial=bool(row["partial"]),
                requests=requests,
                errors=errors,
                error_rate=_round_rate(errors, requests) if requests > 0 else 0.0,
                input_tokens=int(row["input_tokens"]),
                output_tokens=int(row["output_tokens"]),
                total_tokens=int(row["total_tokens"]),
                estimated_cost_usd=format_usd(cost_decimal) or "0.00000000",
                priced_requests=int(row["priced_requests"]),
                avg_latency_ms=_opt_latency(row["avg_latency_ms"]),
                p50_latency_ms=_opt_latency(row["p50_latency_ms"]),
                p95_latency_ms=_opt_latency(row["p95_latency_ms"]),
                p99_latency_ms=_opt_latency(row["p99_latency_ms"]),
            )
        )

    return TimeseriesResponse(interval=params.interval, points=points)
