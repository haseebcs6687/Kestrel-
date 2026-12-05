"""Parameterized PostgreSQL analytics queries and bounded statement timeout helper."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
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
