"""Parameterized PostgreSQL analytics queries and bounded statement timeout helper."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.orm import Session

ANALYTICS_STATEMENT_TIMEOUT = "10s"


class AnalyticsTimeout(Exception):  # noqa: N818
    """Raised when a PostgreSQL analytics query exceeds ANALYTICS_STATEMENT_TIMEOUT."""


def _is_statement_timeout(exc: DBAPIError) -> bool:
    """Detect PostgreSQL SQLSTATE 57014 statement_timeout cancellations."""
    sqlstate = getattr(exc.orig, "sqlstate", None)
    return sqlstate == "57014" and "statement timeout" in str(exc).lower()


@contextmanager
def analytics_query(db: Session) -> Iterator[None]:
    """Execute analytics SQL inside a savepoint with SET LOCAL statement_timeout applied."""
    timeout_val = ANALYTICS_STATEMENT_TIMEOUT
    tx = db.begin_nested() if db.in_transaction() else db.begin()
    with tx:
        db.execute(
            text("SELECT set_config('statement_timeout', :timeout, true)"),
            {"timeout": timeout_val},
        )
        try:
            yield
        except (OperationalError, DBAPIError) as exc:
            if _is_statement_timeout(exc):
                raise AnalyticsTimeout("Analytics query timed out") from exc
            raise


def _optional_filter_clauses(
    *,
    provider: str | None,
    model: str | None,
    app_name: str | None,
    params: dict[str, Any],
    prefix: str = "",
) -> str:
    """Build parameterized SQL filter predicates strictly using bound values."""
    clauses: list[str] = []
    if provider is not None:
        clauses.append(f"AND {prefix}provider = :provider")
        params["provider"] = provider
    if model is not None:
        clauses.append(f"AND {prefix}model = :model")
        params["model"] = model
    if app_name is not None:
        clauses.append(f"AND {prefix}app_name = :app_name")
        params["app_name"] = app_name
    return "\n  ".join(clauses)


def fetch_summary_periods(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    prev_from_ts: datetime,
    from_ts: datetime,
    to_ts: datetime,
    provider: str | None,
    model: str | None,
    app_name: str | None,
) -> dict[bool, dict[str, Any]]:
    """Query current and previous period aggregates in one workspace-scoped range scan."""
    params: dict[str, Any] = {
        "workspace_id": workspace_id,
        "prev_from_ts": prev_from_ts,
        "from_ts": from_ts,
        "to_ts": to_ts,
    }
    extra_filters = _optional_filter_clauses(
        provider=provider,
        model=model,
        app_name=app_name,
        params=params,
    )

    sql = text(
        f"""
        SELECT
            (occurred_at >= :from_ts) AS is_current,
            COUNT(*) AS requests,
            COUNT(*) FILTER (WHERE status = 'error') AS errors,
            COALESCE(SUM(input_tokens), 0) AS input_tokens,
            COALESCE(SUM(output_tokens), 0) AS output_tokens,
            COALESCE(SUM(total_tokens), 0) AS total_tokens,
            COALESCE(SUM(total_tokens) FILTER (WHERE token_source = 'measured'), 0)
                AS measured_total_tokens,
            COALESCE(SUM(total_tokens) FILTER (WHERE token_source = 'estimated'), 0)
                AS estimated_total_tokens,
            COALESCE(SUM(estimated_cost_usd) FILTER (WHERE cost_basis = 'list_price'), 0)
                AS estimated_cost_usd,
            COUNT(*) FILTER (WHERE cost_basis = 'list_price') AS priced_requests,
            COUNT(*) FILTER (WHERE cost_basis = 'none') AS unpriced_requests,
            ROUND(
                AVG(latency_ms) FILTER (WHERE status = 'success')::numeric,
                1
            ) AS avg_latency_ms,
            ROUND(
                (
                    percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)
                    FILTER (WHERE status = 'success')
                )::numeric,
                1
            ) AS p50_latency_ms,
            ROUND(
                (
                    percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
                    FILTER (WHERE status = 'success')
                )::numeric,
                1
            ) AS p95_latency_ms,
            ROUND(
                (
                    percentile_cont(0.99) WITHIN GROUP (ORDER BY latency_ms)
                    FILTER (WHERE status = 'success')
                )::numeric,
                1
            ) AS p99_latency_ms
        FROM usage_events
        WHERE workspace_id = :workspace_id
          AND occurred_at >= :prev_from_ts
          AND occurred_at < :to_ts
          {extra_filters}
        GROUP BY 1
        """  # noqa: S608
    )

    with analytics_query(db):
        rows = db.execute(sql, params).mappings().all()

    return {bool(row["is_current"]): dict(row) for row in rows}


def fetch_timeseries_buckets(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    from_ts: datetime,
    to_ts: datetime,
    interval: str,
    provider: str | None,
    model: str | None,
    app_name: str | None,
) -> list[dict[str, Any]]:
    """Query UTC-aligned zero-filled timeseries buckets using PostgreSQL generate_series."""
    if interval == "hour":
        step_interval = "1 hour"
    elif interval == "day":
        step_interval = "1 day"
    else:
        raise ValueError(f"Unsupported interval: {interval}")

    params: dict[str, Any] = {
        "workspace_id": workspace_id,
        "from_ts": from_ts,
        "to_ts": to_ts,
        "interval_unit": interval,
        "step_interval": step_interval,
    }
    extra_filters = _optional_filter_clauses(
        provider=provider,
        model=model,
        app_name=app_name,
        params=params,
        prefix="ue.",
    )

    sql = text(
        f"""
        WITH bounds AS (
            SELECT
                date_trunc(:interval_unit, (:from_ts AT TIME ZONE 'UTC')) AS start_utc,
                date_trunc(
                    :interval_unit,
                    ((:to_ts - interval '1 microsecond') AT TIME ZONE 'UTC')
                ) AS end_utc
        ),
        series AS (
            SELECT gs AS bucket_utc
            FROM bounds
            CROSS JOIN LATERAL generate_series(
                bounds.start_utc,
                bounds.end_utc,
                CAST(:step_interval AS interval)
            ) AS gs
        ),
        agg AS (
            SELECT
                date_trunc(:interval_unit, (ue.occurred_at AT TIME ZONE 'UTC')) AS bucket_utc,
                COUNT(*) AS requests,
                COUNT(*) FILTER (WHERE ue.status = 'error') AS errors,
                COALESCE(SUM(ue.input_tokens), 0) AS input_tokens,
                COALESCE(SUM(ue.output_tokens), 0) AS output_tokens,
                COALESCE(SUM(ue.total_tokens), 0) AS total_tokens,
                COALESCE(
                    SUM(ue.estimated_cost_usd) FILTER (WHERE ue.cost_basis = 'list_price'),
                    0
                ) AS estimated_cost_usd,
                COUNT(*) FILTER (WHERE ue.cost_basis = 'list_price') AS priced_requests,
                ROUND(
                    AVG(ue.latency_ms) FILTER (WHERE ue.status = 'success')::numeric,
                    1
                ) AS avg_latency_ms,
                ROUND(
                    (
                        percentile_cont(0.5) WITHIN GROUP (ORDER BY ue.latency_ms)
                        FILTER (WHERE ue.status = 'success')
                    )::numeric,
                    1
                ) AS p50_latency_ms,
                ROUND(
                    (
                        percentile_cont(0.95) WITHIN GROUP (ORDER BY ue.latency_ms)
                        FILTER (WHERE ue.status = 'success')
                    )::numeric,
                    1
                ) AS p95_latency_ms,
                ROUND(
                    (
                        percentile_cont(0.99) WITHIN GROUP (ORDER BY ue.latency_ms)
                        FILTER (WHERE ue.status = 'success')
                    )::numeric,
                    1
                ) AS p99_latency_ms
            FROM usage_events AS ue
            WHERE ue.workspace_id = :workspace_id
              AND ue.occurred_at >= :from_ts
              AND ue.occurred_at < :to_ts
              {extra_filters}
            GROUP BY 1
        )
        SELECT
            (s.bucket_utc AT TIME ZONE 'UTC') AS bucket_start,
            (
                (:from_ts > (s.bucket_utc AT TIME ZONE 'UTC'))
                OR (:to_ts < ((s.bucket_utc + CAST(:step_interval AS interval)) AT TIME ZONE 'UTC'))
            ) AS partial,
            COALESCE(a.requests, 0) AS requests,
            COALESCE(a.errors, 0) AS errors,
            COALESCE(a.input_tokens, 0) AS input_tokens,
            COALESCE(a.output_tokens, 0) AS output_tokens,
            COALESCE(a.total_tokens, 0) AS total_tokens,
            COALESCE(a.estimated_cost_usd, 0) AS estimated_cost_usd,
            COALESCE(a.priced_requests, 0) AS priced_requests,
            a.avg_latency_ms,
            a.p50_latency_ms,
            a.p95_latency_ms,
            a.p99_latency_ms
        FROM series AS s
        LEFT JOIN agg AS a ON a.bucket_utc = s.bucket_utc
        ORDER BY s.bucket_utc ASC
        """  # noqa: S608
    )

    with analytics_query(db):
        rows = db.execute(sql, params).mappings().all()

    return [dict(row) for row in rows]


_BREAKDOWN_GROUP_WHITELIST: dict[str, tuple[str, str, str]] = {
    "provider": (
        "provider",
        "provider AS provider, NULL::text AS model, NULL::text AS app_name",
        "provider ASC",
    ),
    "model": (
        "provider, model",
        "provider AS provider, model AS model, NULL::text AS app_name",
        "provider ASC, model ASC",
    ),
    "app": (
        "app_name",
        "NULL::text AS provider, NULL::text AS model, app_name AS app_name",
        "app_name ASC",
    ),
}

_BREAKDOWN_SORT_WHITELIST: dict[str, str] = {
    "requests": "requests DESC",
    "cost": "estimated_cost_usd DESC",
    "tokens": "total_tokens DESC",
    "errors": "errors DESC",
    "p95": "p95_latency_ms DESC NULLS LAST",
}


def fetch_breakdown_rows(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    from_ts: datetime,
    to_ts: datetime,
    by: str,
    sort: str,
    limit: int,
    provider: str | None,
    model: str | None,
    app_name: str | None,
) -> list[dict[str, Any]]:
    """Query grouped breakdown metrics with window total_groups and total_requests."""
    if by not in _BREAKDOWN_GROUP_WHITELIST:
        raise ValueError(f"Unsupported breakdown dimension: {by}")
    if sort not in _BREAKDOWN_SORT_WHITELIST:
        raise ValueError(f"Unsupported breakdown sort: {sort}")

    group_cols, select_keys, tie_order = _BREAKDOWN_GROUP_WHITELIST[by]
    sort_expr = _BREAKDOWN_SORT_WHITELIST[sort]

    params: dict[str, Any] = {
        "workspace_id": workspace_id,
        "from_ts": from_ts,
        "to_ts": to_ts,
        "limit": limit,
    }
    extra_filters = _optional_filter_clauses(
        provider=provider,
        model=model,
        app_name=app_name,
        params=params,
    )

    sql = text(
        f"""
        WITH grouped AS (
            SELECT
                {select_keys},
                COUNT(*) AS requests,
                COUNT(*) FILTER (WHERE status = 'error') AS errors,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                COALESCE(SUM(estimated_cost_usd) FILTER (WHERE cost_basis = 'list_price'), 0)
                    AS estimated_cost_usd,
                COUNT(*) FILTER (WHERE cost_basis = 'list_price') AS priced_requests,
                ROUND(
                    AVG(latency_ms) FILTER (WHERE status = 'success')::numeric,
                    1
                ) AS avg_latency_ms,
                ROUND(
                    (
                        percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)
                        FILTER (WHERE status = 'success')
                    )::numeric,
                    1
                ) AS p50_latency_ms,
                ROUND(
                    (
                        percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
                        FILTER (WHERE status = 'success')
                    )::numeric,
                    1
                ) AS p95_latency_ms,
                COUNT(*) OVER() AS total_groups,
                SUM(COUNT(*)) OVER() AS total_window_requests
            FROM usage_events
            WHERE workspace_id = :workspace_id
              AND occurred_at >= :from_ts
              AND occurred_at < :to_ts
              {extra_filters}
            GROUP BY {group_cols}
        )
        SELECT *
        FROM grouped
        ORDER BY {sort_expr}, {tie_order}
        LIMIT :limit
        """  # noqa: S608
    )

    with analytics_query(db):
        rows = db.execute(sql, params).mappings().all()

    return [dict(row) for row in rows]


def fetch_latency_distribution(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    from_ts: datetime,
    to_ts: datetime,
    provider: str | None,
    model: str | None,
    app_name: str | None,
) -> dict[str, Any]:
    """Query fixed-edge histogram counts over successful requests in one table pass."""
    params: dict[str, Any] = {
        "workspace_id": workspace_id,
        "from_ts": from_ts,
        "to_ts": to_ts,
    }
    extra_filters = _optional_filter_clauses(
        provider=provider,
        model=model,
        app_name=app_name,
        params=params,
    )

    sql = text(
        f"""
        SELECT
            COUNT(*) AS successful_requests,
            COUNT(*) FILTER (WHERE latency_ms >= 0 AND latency_ms < 100) AS b0,
            COUNT(*) FILTER (WHERE latency_ms >= 100 AND latency_ms < 250) AS b1,
            COUNT(*) FILTER (WHERE latency_ms >= 250 AND latency_ms < 500) AS b2,
            COUNT(*) FILTER (WHERE latency_ms >= 500 AND latency_ms < 1000) AS b3,
            COUNT(*) FILTER (WHERE latency_ms >= 1000 AND latency_ms < 2000) AS b4,
            COUNT(*) FILTER (WHERE latency_ms >= 2000 AND latency_ms < 5000) AS b5,
            COUNT(*) FILTER (WHERE latency_ms >= 5000 AND latency_ms < 10000) AS b6,
            COUNT(*) FILTER (WHERE latency_ms >= 10000) AS b7
        FROM usage_events
        WHERE workspace_id = :workspace_id
          AND occurred_at >= :from_ts
          AND occurred_at < :to_ts
          AND status = 'success'
          {extra_filters}
        """  # noqa: S608
    )

    with analytics_query(db):
        row = db.execute(sql, params).mappings().one()

    return dict(row)


def fetch_cost_anomalies(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    scan_start_ts: datetime,
    from_ts: datetime,
    to_ts: datetime,
    factor: float,
    min_cost_usd: Decimal,
    baseline_days: int,
    provider: str | None,
    model: str | None,
    app_name: str | None,
) -> list[dict[str, Any]]:
    """Evaluate daily per-app costs against trailing median baselines in one scan."""
    params: dict[str, Any] = {
        "workspace_id": workspace_id,
        "scan_start_ts": scan_start_ts,
        "from_ts": from_ts,
        "to_ts": to_ts,
        "factor": factor,
        "min_cost_usd": min_cost_usd,
        "baseline_days": baseline_days,
    }
    extra_filters = _optional_filter_clauses(
        provider=provider,
        model=model,
        app_name=app_name,
        params=params,
    )

    sql = text(
        f"""
        WITH daily AS (
            SELECT
                (occurred_at AT TIME ZONE 'UTC')::date AS utc_day,
                app_name,
                COUNT(*) FILTER (WHERE occurred_at >= :from_ts) AS in_range_requests,
                COUNT(*) FILTER (WHERE occurred_at >= :from_ts AND cost_basis = 'none')
                    AS in_range_unpriced,
                COALESCE(SUM(estimated_cost_usd) FILTER (WHERE cost_basis = 'list_price'), 0)
                    AS full_day_cost_usd,
                COALESCE(
                    SUM(estimated_cost_usd)
                    FILTER (WHERE occurred_at >= :from_ts AND cost_basis = 'list_price'),
                    0
                ) AS in_range_cost_usd
            FROM usage_events
            WHERE workspace_id = :workspace_id
              AND occurred_at >= :scan_start_ts
              AND occurred_at < :to_ts
              {extra_filters}
            GROUP BY 1, 2
        ),
        unpriced_total AS (
            SELECT COALESCE(SUM(in_range_unpriced), 0)::bigint AS unpriced_requests
            FROM daily
        ),
        evaluated AS (
            SELECT
                td.utc_day AS day,
                td.app_name,
                td.in_range_cost_usd AS cost_usd,
                b.baseline_usd,
                td.in_range_requests AS requests
            FROM daily AS td
            CROSS JOIN LATERAL (
                SELECT
                    COUNT(bd.utc_day) AS active_days,
                    COALESCE(
                        ROUND(
                            CAST(
                                percentile_cont(0.5) WITHIN GROUP (
                                    ORDER BY COALESCE(bd.full_day_cost_usd, 0)
                                ) AS numeric
                            ),
                            8
                        ),
                        0
                    ) AS baseline_usd
                FROM generate_series(
                    td.utc_day - CAST(:baseline_days AS integer),
                    td.utc_day - 1,
                    interval '1 day'
                ) AS d(day)
                LEFT JOIN daily AS bd
                  ON bd.app_name = td.app_name
                 AND bd.utc_day = d.day::date
            ) AS b
            WHERE td.in_range_requests > 0
              AND b.active_days >= 3
              AND td.in_range_cost_usd >= :min_cost_usd
              AND (
                  (b.baseline_usd = 0)
                  OR (
                      b.baseline_usd > 0
                      AND td.in_range_cost_usd >= CAST(:factor AS numeric) * b.baseline_usd
                  )
              )
            ORDER BY day DESC, cost_usd DESC, app_name ASC
            LIMIT 100
        )
        SELECT
            ut.unpriced_requests,
            e.day,
            e.app_name,
            e.cost_usd,
            e.baseline_usd,
            e.requests
        FROM unpriced_total AS ut
        LEFT JOIN evaluated AS e ON true
        ORDER BY e.day DESC NULLS LAST, e.cost_usd DESC NULLS LAST, e.app_name ASC NULLS LAST
        """  # noqa: S608
    )

    with analytics_query(db):
        rows = db.execute(sql, params).mappings().all()

    return [dict(row) for row in rows]
