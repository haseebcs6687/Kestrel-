"""Analytics aggregation service formatting metrics cleanly without float money arithmetic."""

import uuid
from datetime import UTC, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.modules.analytics.params import (
    AnalyticsFilters,
    BreakdownParams,
    CostAnomalyParams,
    TimeseriesParams,
)
from app.modules.analytics.queries import (
    fetch_breakdown_rows,
    fetch_cost_anomalies,
    fetch_latency_distribution,
    fetch_summary_periods,
    fetch_timeseries_buckets,
)
from app.modules.analytics.schemas import (
    AnalyticsFilterEcho,
    AnalyticsPeriod,
    BreakdownItem,
    BreakdownResponse,
    CostAnomaliesResponse,
    CostAnomalyItem,
    CostAnomalyParametersEcho,
    LatencyBucket,
    LatencyDistributionResponse,
    SummaryMetrics,
    SummaryResponse,
    TimeseriesPoint,
    TimeseriesResponse,
)
from app.modules.pricing.cost import format_usd

LATENCY_BUCKET_EDGES: tuple[tuple[int, int | None, str], ...] = (
    (0, 100, "b0"),
    (100, 250, "b1"),
    (250, 500, "b2"),
    (500, 1000, "b3"),
    (1000, 2000, "b4"),
    (2000, 5000, "b5"),
    (5000, 10000, "b6"),
    (10000, None, "b7"),
)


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


def _as_decimal(val: Any) -> Decimal:
    return val if isinstance(val, Decimal) else Decimal(str(val))


def get_breakdown(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    params: BreakdownParams,
) -> BreakdownResponse:
    """Return top-K grouped usage metrics with overall share_of_requests."""
    rows = fetch_breakdown_rows(
        db,
        workspace_id=workspace_id,
        from_ts=params.from_ts,
        to_ts=params.to_ts,
        by=params.by,
        sort=params.sort,
        limit=params.limit,
        provider=params.provider,
        model=params.model,
        app_name=params.app_name,
    )

    if not rows:
        return BreakdownResponse(by=params.by, total_groups=0, items=[])

    total_groups = int(rows[0]["total_groups"])
    window_requests = int(rows[0]["total_window_requests"])
    items: list[BreakdownItem] = []
    for row in rows:
        requests = int(row["requests"])
        errors = int(row["errors"])
        cost_dec = _as_decimal(row["estimated_cost_usd"])
        share = round(requests / window_requests, 6) if window_requests > 0 else 0.0
        items.append(
            BreakdownItem(
                provider=row["provider"],
                model=row["model"],
                app_name=row["app_name"],
                requests=requests,
                errors=errors,
                error_rate=_round_rate(errors, requests) if requests > 0 else 0.0,
                total_tokens=int(row["total_tokens"]),
                estimated_cost_usd=format_usd(cost_dec) or "0.00000000",
                priced_requests=int(row["priced_requests"]),
                avg_latency_ms=_opt_latency(row["avg_latency_ms"]),
                p50_latency_ms=_opt_latency(row["p50_latency_ms"]),
                p95_latency_ms=_opt_latency(row["p95_latency_ms"]),
                share_of_requests=share,
            )
        )

    return BreakdownResponse(by=params.by, total_groups=total_groups, items=items)


def get_latency_distribution(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    filters: AnalyticsFilters,
) -> LatencyDistributionResponse:
    """Return fixed-edge latency distribution over successful requests."""
    row = fetch_latency_distribution(
        db,
        workspace_id=workspace_id,
        from_ts=filters.from_ts,
        to_ts=filters.to_ts,
        provider=filters.provider,
        model=filters.model,
        app_name=filters.app_name,
    )
    buckets = [
        LatencyBucket(lower_ms=low, upper_ms=high, count=int(row[col]))
        for low, high, col in LATENCY_BUCKET_EDGES
    ]
    return LatencyDistributionResponse(
        successful_requests=int(row["successful_requests"]),
        buckets=buckets,
    )


def get_cost_anomalies(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    params: CostAnomalyParams,
) -> CostAnomaliesResponse:
    """Detect daily per-application spend spikes exceeding factor * trailing median baseline."""
    first_utc_day = params.from_ts.astimezone(UTC).date()
    scan_start_day = first_utc_day - timedelta(days=params.baseline_days)
    scan_start_ts = datetime.combine(scan_start_day, time.min, tzinfo=UTC)

    rows = fetch_cost_anomalies(
        db,
        workspace_id=workspace_id,
        scan_start_ts=scan_start_ts,
        from_ts=params.from_ts,
        to_ts=params.to_ts,
        factor=params.factor,
        min_cost_usd=params.min_cost_usd,
        baseline_days=params.baseline_days,
        provider=params.provider,
        model=params.model,
        app_name=params.app_name,
    )

    unpriced_requests = int(rows[0]["unpriced_requests"]) if rows else 0
    anomalies: list[CostAnomalyItem] = []
    for row in rows:
        if row["day"] is None:
            continue
        cost_dec = _as_decimal(row["cost_usd"])
        baseline_dec = _as_decimal(row["baseline_usd"])
        ratio: float | None = None
        if baseline_dec > Decimal("0"):
            ratio_decimal = (cost_dec / baseline_dec).quantize(
                Decimal("0.0001"),
                rounding=ROUND_HALF_UP,
            )
            ratio = float(ratio_decimal)
        anomalies.append(
            CostAnomalyItem(
                day=row["day"],
                app_name=row["app_name"],
                cost_usd=format_usd(cost_dec) or "0.00000000",
                baseline_usd=format_usd(baseline_dec) or "0.00000000",
                ratio=ratio,
                requests=int(row["requests"]),
            )
        )

    return CostAnomaliesResponse(
        parameters=CostAnomalyParametersEcho(
            factor=params.factor,
            min_cost_usd=format_usd(params.min_cost_usd) or "0.00000000",
            baseline_days=params.baseline_days,
        ),
        unpriced_requests=unpriced_requests,
        anomalies=anomalies,
    )
