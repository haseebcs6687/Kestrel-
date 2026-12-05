"""Common analytics query parameter parsing, UTC normalization, and validation dependencies."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import Depends, Query
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime

MAX_RANGE_DAYS = 92
MAX_HOUR_INTERVAL_DAYS = 14
MAX_FUTURE_OFFSET = timedelta(minutes=5)
DEFAULT_WINDOW = timedelta(hours=24)
MAX_BREAKDOWN_LIMIT = 50
MIN_ANOMALY_FACTOR = 2.0
MAX_ANOMALY_FACTOR = 20.0
MIN_BASELINE_DAYS = 3
MAX_BASELINE_DAYS = 14


def get_now() -> datetime:
    """Return current timezone-aware UTC timestamp (overridable in tests)."""
    return datetime.now(UTC)


def _validation_error(loc: list[str | int], msg: str) -> RequestValidationError:
    return RequestValidationError([{"type": "value_error", "loc": loc, "msg": msg}])


@dataclass(frozen=True, slots=True)
class AnalyticsFilters:
    """Normalized UTC time window and optional exact-match telemetry filters."""

    from_ts: datetime
    to_ts: datetime
    provider: str | None = None
    model: str | None = None
    app_name: str | None = None


@dataclass(frozen=True, slots=True)
class TimeseriesParams(AnalyticsFilters):
    """Validated timeseries query parameters including resolved bucket interval."""

    interval: Literal["hour", "day"] = "hour"


@dataclass(frozen=True, slots=True)
class BreakdownParams(AnalyticsFilters):
    """Validated breakdown grouping, sorting, and limit parameters."""

    by: Literal["provider", "model", "app"] = "provider"
    sort: Literal["requests", "cost", "tokens", "errors", "p95"] = "requests"
    limit: int = 10


@dataclass(frozen=True, slots=True)
class CostAnomalyParams(AnalyticsFilters):
    """Validated cost-anomaly threshold and baseline window parameters."""

    factor: float = 3.0
    min_cost_usd: Decimal = Decimal("0.01")
    baseline_days: int = 7


def get_analytics_filters(
    now: Annotated[datetime, Depends(get_now)],
    from_param: Annotated[AwareDatetime | None, Query(alias="from")] = None,
    to_param: Annotated[AwareDatetime | None, Query(alias="to")] = None,
    provider: Annotated[str | None, Query(min_length=1, max_length=128)] = None,
    model: Annotated[str | None, Query(min_length=1, max_length=128)] = None,
    app_name: Annotated[str | None, Query(min_length=1, max_length=128)] = None,
) -> AnalyticsFilters:
    """Resolve and validate [from, to) UTC bounds and exact-match optional filters."""
    now_utc = now.astimezone(UTC)
    effective_to = to_param.astimezone(UTC) if to_param is not None else now_utc
    effective_from = (
        from_param.astimezone(UTC) if from_param is not None else effective_to - DEFAULT_WINDOW
    )

    if effective_to > now_utc + MAX_FUTURE_OFFSET:
        raise _validation_error(
            ["query", "to"],
            "to timestamp must not be more than 5 minutes in the future",
        )
    if effective_from >= effective_to:
        raise _validation_error(
            ["query", "from"],
            "from timestamp must be strictly before to timestamp",
        )
    if (effective_to - effective_from) > timedelta(days=MAX_RANGE_DAYS):
        raise _validation_error(
            ["query", "to"],
            f"date range span must not exceed {MAX_RANGE_DAYS} days",
        )

    return AnalyticsFilters(
        from_ts=effective_from,
        to_ts=effective_to,
        provider=provider,
        model=model,
        app_name=app_name,
    )


def get_timeseries_params(
    base: Annotated[AnalyticsFilters, Depends(get_analytics_filters)],
    interval: Annotated[Literal["hour", "day"] | None, Query()] = None,
) -> TimeseriesParams:
    """Resolve interval default (<=48h -> hour, else day) and enforce span caps."""
    span = base.to_ts - base.from_ts
    resolved: Literal["hour", "day"]
    if interval is None:
        resolved = "hour" if span <= timedelta(hours=48) else "day"
    else:
        resolved = interval

    if resolved == "hour" and span > timedelta(days=MAX_HOUR_INTERVAL_DAYS):
        raise _validation_error(
            ["query", "interval"],
            f"hour interval requires range span <= {MAX_HOUR_INTERVAL_DAYS} days",
        )
    if resolved == "day" and span > timedelta(days=MAX_RANGE_DAYS):
        raise _validation_error(
            ["query", "interval"],
            f"day interval requires range span <= {MAX_RANGE_DAYS} days",
        )

    return TimeseriesParams(
        from_ts=base.from_ts,
        to_ts=base.to_ts,
        provider=base.provider,
        model=base.model,
        app_name=base.app_name,
        interval=resolved,
    )


def get_breakdown_params(
    base: Annotated[AnalyticsFilters, Depends(get_analytics_filters)],
    by: Annotated[Literal["provider", "model", "app"], Query()],
    sort: Annotated[Literal["requests", "cost", "tokens", "errors", "p95"], Query()] = "requests",
    limit: Annotated[int, Query(ge=1, le=MAX_BREAKDOWN_LIMIT)] = 10,
) -> BreakdownParams:
    """Resolve validated breakdown query parameters."""
    return BreakdownParams(
        from_ts=base.from_ts,
        to_ts=base.to_ts,
        provider=base.provider,
        model=base.model,
        app_name=base.app_name,
        by=by,
        sort=sort,
        limit=limit,
    )


def get_cost_anomaly_params(
    base: Annotated[AnalyticsFilters, Depends(get_analytics_filters)],
    factor: Annotated[float, Query(ge=MIN_ANOMALY_FACTOR, le=MAX_ANOMALY_FACTOR)] = 3.0,
    min_cost_usd: Annotated[Decimal, Query(ge=Decimal("0"), allow_inf_nan=False)] = Decimal("0.01"),
    baseline_days: Annotated[int, Query(ge=MIN_BASELINE_DAYS, le=MAX_BASELINE_DAYS)] = 7,
) -> CostAnomalyParams:
    """Resolve validated cost-anomaly detection parameters."""
    return CostAnomalyParams(
        from_ts=base.from_ts,
        to_ts=base.to_ts,
        provider=base.provider,
        model=base.model,
        app_name=base.app_name,
        factor=factor,
        min_cost_usd=min_cost_usd,
        baseline_days=baseline_days,
    )
