"""Comprehensive PostgreSQL tests for Milestone 11b analytics endpoints and security."""

from __future__ import annotations

import ast
import re
import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

import app.modules.analytics.queries as analytics_queries
from app.cli.seed_demo import seed_demo
from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.security import generate_api_key
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.pricing.cost import format_usd
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace

MONEY_RE = re.compile(r"^\d+\.\d{8}$")
FIXED_NOW = datetime(2026, 12, 15, 12, 0, 0, tzinfo=UTC)


@pytest.fixture
def analytics_client(db_session: Session) -> Generator[TestClient]:
    """Provide FastAPI TestClient wired to transactional db_session and fixed get_now."""
    from app.modules.analytics.params import get_now

    get_settings.cache_clear()
    reset_db_connections()
    app = create_app()

    def override_get_db() -> Generator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_now] = lambda: FIXED_NOW
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    get_settings.cache_clear()
    reset_db_connections()


def _mk_ws_user(
    db: Session,
    *,
    email: str,
    role: str = Role.ADMIN.value,
) -> tuple[Workspace, User, str]:
    ws = Workspace(name=f"WS-{email}", slug=f"ws-{uuid.uuid4().hex[:8]}")
    db.add(ws)
    db.flush()
    user = User(
        workspace_id=ws.id,
        email=email.lower(),
        password_hash=hash_password("AnalyticsPass123!"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    tok, _ = create_access_token(user.id)
    return ws, user, tok


def _ev(
    ws_id: uuid.UUID,
    occurred_at: datetime,
    *,
    app_name: str = "app-a",
    provider: str = "openai",
    model: str = "gpt-4o",
    input_tokens: int = 100,
    output_tokens: int = 50,
    token_source: str = "measured",  # noqa: S107
    latency_ms: int = 100,
    status: str = "success",
    error_type: str | None = None,
    cost_usd: Decimal | None = Decimal("0.00100000"),
    cost_basis: str = "list_price",
) -> UsageEvent:
    return UsageEvent(
        workspace_id=ws_id,
        occurred_at=occurred_at,
        app_name=app_name,
        provider=provider,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        total_tokens=input_tokens + output_tokens,
        token_source=token_source,
        latency_ms=latency_ms,
        status=status,
        error_type=error_type,
        input_price_per_1m_usd=Decimal("1.00") if cost_basis == "list_price" else None,
        output_price_per_1m_usd=Decimal("2.00") if cost_basis == "list_price" else None,
        estimated_cost_usd=cost_usd if cost_basis == "list_price" else None,
        cost_basis=cost_basis,
    )


def _manual_percentile_cont(values: list[int], q: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(float(ordered[0]), 1)
    idx = q * (len(ordered) - 1)
    lo = int(idx)
    hi = min(lo + 1, len(ordered) - 1)
    frac = idx - lo
    val = ordered[lo] + frac * (ordered[hi] - ordered[lo])
    return round(val, 1)


def test_summary_aggregates_percentiles_period_boundaries_and_filters(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Verify exact summary KPIs, period [from, to), error exclusion from latency, and filters."""
    ws, _, tok = _mk_ws_user(db_session, email="sum_admin@example.com")
    from_ts = FIXED_NOW - timedelta(hours=24)  # 2026-12-14T12:00:00Z
    to_ts = FIXED_NOW  # 2026-12-15T12:00:00Z

    rows = [
        # Exactly at `from` -> INCLUDED (success #1: latency 100)
        _ev(
            ws.id,
            from_ts,
            app_name="bot",
            provider="openai",
            model="gpt-4o",
            input_tokens=100,
            output_tokens=20,
            token_source="measured",
            latency_ms=100,
            cost_usd=Decimal("0.00100000"),
        ),
        # Success #2..5 inside current window (estimated token source on #2, unpriced on #5)
        _ev(
            ws.id,
            from_ts + timedelta(hours=1),
            app_name="bot",
            provider="openai",
            model="gpt-4o",
            input_tokens=200,
            output_tokens=30,
            token_source="estimated",
            latency_ms=200,
            cost_usd=Decimal("0.00200000"),
        ),
        _ev(
            ws.id,
            from_ts + timedelta(hours=2),
            app_name="search",
            provider="anthropic",
            model="claude-3",
            input_tokens=300,
            output_tokens=40,
            token_source="measured",
            latency_ms=300,
            cost_usd=Decimal("0.00300000"),
        ),
        _ev(
            ws.id,
            from_ts + timedelta(hours=3),
            app_name="search",
            provider="anthropic",
            model="claude-3",
            input_tokens=400,
            output_tokens=50,
            token_source="measured",
            latency_ms=400,
            cost_usd=None,
            cost_basis="none",
        ),
        _ev(
            ws.id,
            to_ts - timedelta(seconds=1),
            app_name="search",
            provider="google",
            model="gemini-pro",
            input_tokens=500,
            output_tokens=60,
            token_source="estimated",
            latency_ms=500,
            cost_usd=Decimal("0.00400000"),
        ),
        # Error event inside window with huge latency -> MUST be excluded from latency stats
        _ev(
            ws.id,
            from_ts + timedelta(hours=4),
            app_name="bot",
            provider="openai",
            model="gpt-4o",
            input_tokens=50,
            output_tokens=0,
            token_source="measured",
            latency_ms=50_000,
            status="error",
            error_type="Timeout",
            cost_usd=None,
            cost_basis="none",
        ),
        # Exactly at `to` -> EXCLUDED
        _ev(
            ws.id,
            to_ts,
            app_name="bot",
            provider="openai",
            model="gpt-4o",
            latency_ms=999,
            cost_usd=Decimal("9.99999999"),
        ),
        # Previous window event ([from - 24h, from))
        _ev(
            ws.id,
            from_ts - timedelta(hours=5),
            app_name="bot",
            provider="openai",
            model="gpt-4o",
            input_tokens=1000,
            output_tokens=100,
            latency_ms=250,
            cost_usd=Decimal("0.01500000"),
        ),
    ]
    db_session.add_all(rows)
    db_session.commit()

    # Default window uses get_now() == FIXED_NOW (last 24h)
    resp = analytics_client.get(
        "/api/v1/analytics/summary",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["period"]["from"] == "2026-12-14T12:00:00Z"
    assert body["period"]["to"] == "2026-12-15T12:00:00Z"

    cur = body["current"]
    assert cur["requests"] == 6
    assert cur["errors"] == 1
    assert cur["error_rate"] == round(1 / 6, 4)
    assert cur["input_tokens"] == 1550
    assert cur["output_tokens"] == 200
    assert cur["total_tokens"] == 1750
    assert cur["measured_total_tokens"] == 960  # (100+20) + (300+40) + (400+50) + (50+0)
    assert cur["estimated_total_tokens"] == 790  # (200+30) + (500+60)
    assert cur["estimated_cost_usd"] == "0.01000000"
    assert MONEY_RE.match(cur["estimated_cost_usd"])
    assert cur["priced_requests"] == 4
    assert cur["unpriced_requests"] == 2
    assert cur["cost_coverage"] == round(4 / 6, 4)
    # Latencies on 5 successes: [100, 200, 300, 400, 500]
    assert cur["avg_latency_ms"] == 300.0
    assert cur["p50_latency_ms"] == 300.0
    assert cur["p95_latency_ms"] == 480.0
    assert cur["p99_latency_ms"] == 496.0

    prev = body["previous"]
    assert prev["requests"] == 1
    assert prev["estimated_cost_usd"] == "0.01500000"
    assert prev["avg_latency_ms"] == 250.0

    # Filter tests & case sensitivity
    filtered = analytics_client.get(
        "/api/v1/analytics/summary?provider=openai&model=gpt-4o&app_name=bot",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert filtered["current"]["requests"] == 3
    assert filtered["current"]["errors"] == 1
    assert filtered["current"]["estimated_cost_usd"] == "0.00300000"
    assert filtered["filters"] == {"provider": "openai", "model": "gpt-4o", "app_name": "bot"}

    # Wrong case & unknown value -> 0s & null latencies/coverage
    for bad_q in ["provider=OpenAI", "provider=nonexistent"]:
        zero = analytics_client.get(
            f"/api/v1/analytics/summary?{bad_q}",
            headers={"Authorization": f"Bearer {tok}"},
        ).json()["current"]
        assert zero["requests"] == 0
        assert zero["error_rate"] == 0.0
        assert zero["estimated_cost_usd"] == "0.00000000"
        assert zero["cost_coverage"] is None
        assert zero["avg_latency_ms"] is None
        assert zero["p50_latency_ms"] is None
        assert zero["p95_latency_ms"] is None
        assert zero["p99_latency_ms"] is None

    # Window with ONLY errors -> latency nulls, error_rate 1.0
    ws_err, _, err_tok = _mk_ws_user(db_session, email="err_only@example.com")
    db_session.add(
        _ev(
            ws_err.id,
            FIXED_NOW - timedelta(hours=1),
            latency_ms=400,
            status="error",
            error_type="RateLimit",
            cost_basis="none",
        )
    )
    db_session.commit()
    err_sum = analytics_client.get(
        "/api/v1/analytics/summary",
        headers={"Authorization": f"Bearer {err_tok}"},
    ).json()["current"]
    assert err_sum["requests"] == 1
    assert err_sum["errors"] == 1
    assert err_sum["error_rate"] == 1.0
    assert err_sum["avg_latency_ms"] is None and err_sum["p95_latency_ms"] is None


def test_timeseries_zerofill_partial_flags_utc_timezone_and_limits(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Verify generate_series zero-fill, partial edges, Asia/Karachi TZ immunity, and limits."""
    ws, _, tok = _mk_ws_user(db_session, email="ts_admin@example.com")
    db_session.add_all(
        [
            _ev(
                ws.id,
                datetime(2026, 12, 10, 0, 45, 0, tzinfo=UTC),
                input_tokens=100,
                output_tokens=50,
                cost_usd=Decimal("0.00123456"),
            ),
            _ev(
                ws.id,
                datetime(2026, 12, 10, 2, 10, 0, tzinfo=UTC),
                input_tokens=200,
                output_tokens=100,
                status="error",
                error_type="Timeout",
                cost_basis="none",
            ),
        ]
    )
    db_session.commit()

    # Partially aligned 3h15m window -> 4 hourly buckets (edges partial, inner full)
    r = analytics_client.get(
        "/api/v1/analytics/timeseries"
        "?from=2026-12-10T00:30:00Z&to=2026-12-10T03:15:00Z&interval=hour",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert r.status_code == 200
    ts_data = r.json()
    assert ts_data["interval"] == "hour"
    pts = ts_data["points"]
    assert len(pts) == 4  # 00:00 (partial), 01:00 (empty), 02:00 (full), 03:00 (partial)
    assert [p["partial"] for p in pts] == [True, False, False, True]
    assert pts[1]["requests"] == 0 and pts[1]["avg_latency_ms"] is None
    assert pts[0]["estimated_cost_usd"] == "0.00123456"

    # Sums over timeseries points must match summary exact
    s = analytics_client.get(
        "/api/v1/analytics/summary?from=2026-12-10T00:30:00Z&to=2026-12-10T03:15:00Z",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()["current"]
    assert sum(p["requests"] for p in pts) == s["requests"]
    assert sum(p["errors"] for p in pts) == s["errors"]
    assert sum(p["total_tokens"] for p in pts) == s["total_tokens"]
    assert sum(Decimal(p["estimated_cost_usd"]) for p in pts) == Decimal(s["estimated_cost_usd"])

    # Session timezone Asia/Karachi (+05:00) MUST still return UTC-midnight aligned day buckets
    db_session.execute(text("SET TIME ZONE 'Asia/Karachi'"))
    day_r = analytics_client.get(
        "/api/v1/analytics/timeseries?from=2026-12-08T00:00:00Z&to=2026-12-12T00:00:00Z",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert day_r.status_code == 200
    day_json = day_r.json()
    assert day_json["interval"] == "day"  # >48h defaults to day
    assert len(day_json["points"]) == 4
    assert all(p["bucket_start"].endswith("T00:00:00Z") for p in day_json["points"])
    assert all(p["partial"] is False for p in day_json["points"])
    db_session.execute(text("SET TIME ZONE 'UTC'"))

    # Span limit 422s
    too_long_hr = analytics_client.get(
        "/api/v1/analytics/timeseries"
        "?from=2026-12-01T00:00:00Z&to=2026-12-15T01:00:00Z&interval=hour",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert too_long_hr.status_code == 422

    too_long_day = analytics_client.get(
        "/api/v1/analytics/timeseries"
        "?from=2026-09-01T00:00:00Z&to=2026-12-15T00:00:00Z&interval=day",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert too_long_day.status_code == 422


def test_breakdown_dimensions_sorting_ties_shares_and_validation(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Verify provider/model/app grouping, every sort key, ties, shares, total_groups, and 422s."""
    ws, _, tok = _mk_ws_user(db_session, email="brk_admin@example.com")
    t = FIXED_NOW - timedelta(hours=2)
    db_session.add_all(
        [
            _ev(
                ws.id,
                t,
                provider="openai",
                model="gpt-4o",
                app_name="app-x",
                input_tokens=500,
                latency_ms=100,
                cost_usd=Decimal("0.01000000"),
            ),
            _ev(
                ws.id,
                t,
                provider="openai",
                model="gpt-4o-mini",
                app_name="app-y",
                input_tokens=100,
                latency_ms=900,
                cost_usd=Decimal("0.00100000"),
            ),
            _ev(
                ws.id,
                t,
                provider="anthropic",
                model="claude-3",
                app_name="app-z",
                input_tokens=200,
                latency_ms=200,
                cost_usd=Decimal("0.02000000"),
            ),
            _ev(
                ws.id,
                t,
                provider="anthropic",
                model="claude-3",
                app_name="app-z",
                input_tokens=200,
                latency_ms=5000,
                status="error",
                error_type="Err",
                cost_basis="none",
            ),
            _ev(
                ws.id,
                t,
                provider="google",
                model="gemini-pro",
                app_name="app-w",
                input_tokens=2000,
                latency_ms=300,
                cost_usd=Decimal("0.00500000"),
            ),
        ]
    )
    db_session.commit()

    # by=provider, sort=requests (openai=2, anthropic=2 -> tie broken ascending: anthropic, openai)
    r_prov = analytics_client.get(
        "/api/v1/analytics/breakdown?by=provider&sort=requests&limit=10",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert r_prov["by"] == "provider"
    assert r_prov["total_groups"] == 3
    assert [i["provider"] for i in r_prov["items"]] == ["anthropic", "openai", "google"]
    assert all(i["model"] is None and i["app_name"] is None for i in r_prov["items"])
    assert abs(sum(i["share_of_requests"] for i in r_prov["items"]) - 1.0) < 1e-4

    # by=model fills provider & model, leaves app_name None
    r_mod = analytics_client.get(
        "/api/v1/analytics/breakdown?by=model&sort=cost&limit=2",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert r_mod["total_groups"] == 4
    assert len(r_mod["items"]) == 2
    assert r_mod["items"][0]["provider"] == "anthropic" and r_mod["items"][0]["model"] == "claude-3"
    assert r_mod["items"][0]["app_name"] is None
    assert r_mod["items"][0]["share_of_requests"] == round(2 / 5, 6)

    # All other sorts: tokens, errors, p95; by=app leaves provider/model None
    assert (
        analytics_client.get(
            "/api/v1/analytics/breakdown?by=app&sort=tokens",
            headers={"Authorization": f"Bearer {tok}"},
        ).json()["items"][0]["app_name"]
        == "app-w"
    )
    assert (
        analytics_client.get(
            "/api/v1/analytics/breakdown?by=app&sort=errors",
            headers={"Authorization": f"Bearer {tok}"},
        ).json()["items"][0]["app_name"]
        == "app-z"
    )
    assert (
        analytics_client.get(
            "/api/v1/analytics/breakdown?by=app&sort=p95",
            headers={"Authorization": f"Bearer {tok}"},
        ).json()["items"][0]["app_name"]
        == "app-y"
    )

    for bad in [
        "",
        "?by=unknown",
        "?by=provider&sort=latency",
        "?by=provider&limit=0",
        "?by=provider&limit=51",
    ]:
        assert (
            analytics_client.get(
                f"/api/v1/analytics/breakdown{bad}",
                headers={"Authorization": f"Bearer {tok}"},
            ).status_code
            == 422
        )


def test_latency_distribution_edges_errors_and_filters(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Verify all 8 latency buckets, exact edge placement, error exclusion, and filters."""
    ws, _, tok = _mk_ws_user(db_session, email="lat_admin@example.com")
    t = FIXED_NOW - timedelta(hours=1)
    edge_latencies = [99, 100, 249, 250, 9999, 10000]
    rows = [_ev(ws.id, t, latency_ms=ms) for ms in edge_latencies]
    rows.append(
        _ev(
            ws.id,
            t,
            provider="anthropic",
            latency_ms=1500,
            status="error",
            error_type="E",
            cost_basis="none",
        )
    )
    rows.append(_ev(ws.id, t, provider="anthropic", latency_ms=1200))
    db_session.add_all(rows)
    db_session.commit()

    body = analytics_client.get(
        "/api/v1/analytics/latency-distribution",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert body["unit"] == "ms"
    assert body["successful_requests"] == 7
    buckets = body["buckets"]
    assert len(buckets) == 8
    assert buckets[0] == {"lower_ms": 0, "upper_ms": 100, "count": 1}  # 99
    assert buckets[1] == {"lower_ms": 100, "upper_ms": 250, "count": 2}  # 100, 249
    assert buckets[2] == {"lower_ms": 250, "upper_ms": 500, "count": 1}  # 250
    assert buckets[4] == {"lower_ms": 1000, "upper_ms": 2000, "count": 1}  # 1200
    assert buckets[6] == {"lower_ms": 5000, "upper_ms": 10000, "count": 1}  # 9999
    assert buckets[7] == {"lower_ms": 10000, "upper_ms": None, "count": 1}  # 10000
    assert sum(b["count"] for b in buckets) == body["successful_requests"]

    # Provider filter excludes openai events
    f_body = analytics_client.get(
        "/api/v1/analytics/latency-distribution?provider=anthropic",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert f_body["successful_requests"] == 1 and f_body["buckets"][4]["count"] == 1


def test_cost_anomalies_baseline_thresholds_and_validation(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Verify baseline median before `from`, <3 days guard, zero baseline, and tuning."""
    ws, _, tok = _mk_ws_user(db_session, email="anom_admin@example.com")
    # Target query window: [2026-12-08T00:00:00Z, 2026-12-15T00:00:00Z)
    # Preceding 7d window for Dec 13 starts Dec 6 (< `from`!)
    # App "spiky": $2.00 on Dec 1..12 -> spike $10.00 on Dec 13 (ratio 5.0 >= 3)
    for day_num in range(1, 13):
        db_session.add(
            _ev(
                ws.id,
                datetime(2026, 12, day_num, 10, 0, tzinfo=UTC),
                app_name="spiky",
                cost_usd=Decimal("2.00000000"),
            )
        )
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 13, 10, 0, tzinfo=UTC),
            app_name="spiky",
            cost_usd=Decimal("10.00000000"),
        )
    )
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 14, 10, 0, tzinfo=UTC),
            app_name="spiky",
            cost_usd=Decimal("2.00000000"),
        )
    )

    # App "quiet": steady $5.00/day -> never flagged
    for day_num in range(1, 15):
        db_session.add(
            _ev(
                ws.id,
                datetime(2026, 12, day_num, 11, 0, tzinfo=UTC),
                app_name="quiet",
                cost_usd=Decimal("5.00000000"),
            )
        )

    # App "too-few-days": only 2 active days prior to spike -> MUST NOT be flagged
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 10, 9, 0, tzinfo=UTC),
            app_name="too-few-days",
            cost_usd=Decimal("1.00000000"),
        )
    )
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 11, 9, 0, tzinfo=UTC),
            app_name="too-few-days",
            cost_usd=Decimal("1.00000000"),
        )
    )
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 12, 9, 0, tzinfo=UTC),
            app_name="too-few-days",
            cost_usd=Decimal("50.00000000"),
        )
    )

    # App "zero-base": 3 unpriced active days in 7d baseline, $0.50 spike -> ratio=None
    for day_num in (8, 9, 10):
        db_session.add(
            _ev(
                ws.id,
                datetime(2026, 12, day_num, 8, 0, tzinfo=UTC),
                app_name="zero-base",
                cost_basis="none",
            )
        )
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 12, 8, 0, tzinfo=UTC),
            app_name="zero-base",
            cost_usd=Decimal("0.50000000"),
        )
    )

    # App "tiny-spike": baseline $0.001, spike $0.005 (5x, below default min_cost_usd=0.01)
    for day_num in range(1, 10):
        db_session.add(
            _ev(
                ws.id,
                datetime(2026, 12, day_num, 7, 0, tzinfo=UTC),
                app_name="tiny-spike",
                cost_usd=Decimal("0.00100000"),
            )
        )
    db_session.add(
        _ev(
            ws.id,
            datetime(2026, 12, 10, 7, 0, tzinfo=UTC),
            app_name="tiny-spike",
            cost_usd=Decimal("0.00500000"),
        )
    )
    db_session.commit()

    # Window starts Dec 8 (baseline scans before `from`), default factor=3, min_cost_usd=0.01
    res = analytics_client.get(
        "/api/v1/analytics/cost-anomalies?from=2026-12-08T00:00:00Z&to=2026-12-15T00:00:00Z",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["note"] == "Costs are estimates at list price"
    assert data["unpriced_requests"] == 3
    flagged = {(a["day"], a["app_name"]): a for a in data["anomalies"]}
    assert ("2026-12-13", "spiky") in flagged
    assert flagged[("2026-12-13", "spiky")]["baseline_usd"] == "2.00000000"
    assert flagged[("2026-12-13", "spiky")]["ratio"] == 5.0
    assert ("2026-12-12", "zero-base") in flagged
    assert flagged[("2026-12-12", "zero-base")]["baseline_usd"] == "0.00000000"
    assert flagged[("2026-12-12", "zero-base")]["ratio"] is None
    assert not any(
        a["app_name"] in ("quiet", "too-few-days", "tiny-spike") for a in data["anomalies"]
    )

    # Raising factor=6 suppresses spiky (5x); min_cost_usd=0 at factor=3 reveals tiny-spike
    res_high_f = analytics_client.get(
        "/api/v1/analytics/cost-anomalies"
        "?from=2026-12-08T00:00:00Z&to=2026-12-15T00:00:00Z&factor=6",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert "spiky" not in {a["app_name"] for a in res_high_f["anomalies"]}

    res_low_min = analytics_client.get(
        "/api/v1/analytics/cost-anomalies"
        "?from=2026-12-08T00:00:00Z&to=2026-12-15T00:00:00Z&factor=3&min_cost_usd=0",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert "tiny-spike" in {a["app_name"] for a in res_low_min["anomalies"]}

    # Varying baseline_days changes active window (too-few-days had 2 active days, still < 3)
    res_bd3 = analytics_client.get(
        "/api/v1/analytics/cost-anomalies"
        "?from=2026-12-08T00:00:00Z&to=2026-12-15T00:00:00Z&baseline_days=3",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert res_bd3.status_code == 200
    assert res_bd3.json()["parameters"]["baseline_days"] == 3

    for bad_q in [
        "factor=1.5",
        "factor=21",
        "baseline_days=2",
        "baseline_days=15",
        "min_cost_usd=-0.01",
    ]:
        assert (
            analytics_client.get(
                f"/api/v1/analytics/cost-anomalies?{bad_q}",
                headers={"Authorization": f"Bearer {tok}"},
            ).status_code
            == 422
        )


def test_oracle_python_recomputation_and_demo_spike(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Seed 14x300 rows directly, recompute KPIs in Python, and assert exact equality + spike."""
    ref_day = FIXED_NOW.date() - timedelta(days=1)  # 2026-12-14
    seed_res = seed_demo(
        db_session,
        email="oracle_demo@example.com",
        password="OracleDemoPassword123!",
        days=14,
        events_per_day=300,
        seed=42,
        reference_date=ref_day,
    )
    ws_id = uuid.UUID(seed_res.workspace_id)
    user = db_session.scalar(select(User).where(User.email == "oracle_demo@example.com"))
    assert user is not None
    tok, _ = create_access_token(user.id)

    win_from = datetime(2026, 12, 7, 0, 0, 0, tzinfo=UTC)
    win_to = datetime(2026, 12, 15, 0, 0, 0, tzinfo=UTC)
    rows = db_session.scalars(
        select(UsageEvent).where(
            UsageEvent.workspace_id == ws_id,
            UsageEvent.occurred_at >= win_from,
            UsageEvent.occurred_at < win_to,
        )
    ).all()
    assert len(rows) > 0

    def compute_oracle(sub: list[UsageEvent]) -> dict[str, object]:
        reqs = len(sub)
        errs = sum(1 for r in sub if r.status == "error")
        succ_lat = [r.latency_ms for r in sub if r.status == "success"]
        priced = [r for r in sub if r.cost_basis == "list_price"]
        cost = sum((r.estimated_cost_usd or Decimal("0")) for r in priced)
        avg_lat = round(sum(succ_lat) / len(succ_lat), 1) if succ_lat else None
        return {
            "requests": reqs,
            "errors": errs,
            "error_rate": round(errs / reqs, 4) if reqs else 0.0,
            "total_tokens": sum(r.total_tokens for r in sub),
            "estimated_cost_usd": format_usd(
                Decimal(cost).quantize(Decimal("0.00000001"), rounding=ROUND_HALF_UP)
            ),
            "priced_requests": len(priced),
            "unpriced_requests": sum(1 for r in sub if r.cost_basis == "none"),
            "cost_coverage": round(len(priced) / reqs, 4) if reqs else None,
            "avg_latency_ms": avg_lat,
            "p50_latency_ms": _manual_percentile_cont(succ_lat, 0.5),
            "p95_latency_ms": _manual_percentile_cont(succ_lat, 0.95),
            "p99_latency_ms": _manual_percentile_cont(succ_lat, 0.99),
        }

    api_sum = analytics_client.get(
        "/api/v1/analytics/summary",
        params={"from": win_from.isoformat(), "to": win_to.isoformat()},
        headers={"Authorization": f"Bearer {tok}"},
    ).json()["current"]
    oracle_sum = compute_oracle(rows)
    for k, v in oracle_sum.items():
        assert api_sum[k] == v, f"Summary mismatch on {k}: {api_sum[k]} vs {v}"

    api_brk = analytics_client.get(
        "/api/v1/analytics/breakdown",
        params={
            "by": "provider",
            "limit": 50,
            "from": win_from.isoformat(),
            "to": win_to.isoformat(),
        },
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    for item in api_brk["items"]:
        prov_rows = [r for r in rows if r.provider == item["provider"]]
        o_prov = compute_oracle(prov_rows)
        assert item["requests"] == o_prov["requests"]
        assert item["errors"] == o_prov["errors"]
        assert item["estimated_cost_usd"] == o_prov["estimated_cost_usd"]
        assert item["p95_latency_ms"] == o_prov["p95_latency_ms"]

    # Seeded cost spike on demo-summarizer at ref_day - 2 days (2026-12-12)
    spike_day = (ref_day - timedelta(days=2)).isoformat()
    anom = analytics_client.get(
        "/api/v1/analytics/cost-anomalies",
        params={
            "min_cost_usd": "0",
            "from": "2026-12-10T00:00:00Z",
            "to": win_to.isoformat(),
        },
        headers={"Authorization": f"Bearer {tok}"},
    ).json()["anomalies"]
    assert any(a["day"] == spike_day and a["app_name"] == "demo-summarizer" for a in anom)


def test_security_rbac_tenant_isolation_validation_and_sqli(
    analytics_client: TestClient,
    db_session: Session,
) -> None:
    """Verify 401/200 auth, tenant isolation across all 5 endpoints, 422s, and SQLi safety."""
    ws_a, user_a, tok_a = _mk_ws_user(db_session, email="iso_a@example.com")
    ws_b, _, tok_b = _mk_ws_user(db_session, email="iso_b@example.com", role=Role.VIEWER.value)

    raw_key, prefix, key_hash = generate_api_key()
    db_session.add(
        ApiKey(
            workspace_id=ws_a.id,
            name="analytics-reject-key",
            key_prefix=prefix,
            key_hash=key_hash,
            created_by_user_id=user_a.id,
        )
    )
    db_session.add(
        _ev(
            ws_a.id,
            datetime(2026, 12, 13, 10, 0, tzinfo=UTC),
            app_name="secret-a",
            cost_usd=Decimal("10.00000000"),
        )
    )
    for d in range(1, 13):
        db_session.add(
            _ev(
                ws_a.id,
                datetime(2026, 12, d, 10, 0, tzinfo=UTC),
                app_name="secret-a",
                cost_usd=Decimal("1.00000000"),
            )
        )
    db_session.commit()

    endpoints = [
        "/api/v1/analytics/summary",
        "/api/v1/analytics/timeseries",
        "/api/v1/analytics/breakdown?by=provider",
        "/api/v1/analytics/latency-distribution",
        "/api/v1/analytics/cost-anomalies",
    ]
    for ep in endpoints:
        assert analytics_client.get(ep).status_code == 401
        assert analytics_client.get(ep, headers={"X-API-Key": raw_key}).status_code == 401
        assert (
            analytics_client.get(ep, headers={"Authorization": f"Bearer {tok_b}"}).status_code
            == 200
        )

    # WS B must see zero events across EVERY endpoint
    assert (
        analytics_client.get(endpoints[0], headers={"Authorization": f"Bearer {tok_b}"}).json()[
            "current"
        ]["requests"]
        == 0
    )
    assert all(
        p["requests"] == 0
        for p in analytics_client.get(
            endpoints[1], headers={"Authorization": f"Bearer {tok_b}"}
        ).json()["points"]
    )
    assert (
        analytics_client.get(endpoints[2], headers={"Authorization": f"Bearer {tok_b}"}).json()[
            "items"
        ]
        == []
    )
    assert (
        analytics_client.get(endpoints[3], headers={"Authorization": f"Bearer {tok_b}"}).json()[
            "successful_requests"
        ]
        == 0
    )
    assert (
        analytics_client.get(endpoints[4], headers={"Authorization": f"Bearer {tok_b}"}).json()[
            "anomalies"
        ]
        == []
    )

    # Sanitized 422 without echoing inputs
    secret_marker = "SECRET_NAIVE_MARKER_999"
    for bad_url in [
        f"/api/v1/analytics/summary?from=2026-12-14T00:00:00&provider={secret_marker}",
        "/api/v1/analytics/summary?from=2026-12-15T00:00:00Z&to=2026-12-14T00:00:00Z",
        "/api/v1/analytics/summary?from=2026-08-01T00:00:00Z&to=2026-12-15T00:00:00Z",
        "/api/v1/analytics/summary?to=2026-12-15T12:10:00Z",
        f"/api/v1/analytics/summary?provider={'x' * 129}",
    ]:
        r422 = analytics_client.get(bad_url, headers={"Authorization": f"Bearer {tok_a}"})
        assert r422.status_code == 422
        assert secret_marker not in r422.text
        assert "x" * 129 not in r422.text
        assert all("input" not in err for err in r422.json()["detail"])

    # SQL injection attempts safely return 200 zero results and never harm table
    for sqli in ["x' OR '1'='1", "'; DROP TABLE usage_events; --"]:
        r_sqli = analytics_client.get(
            "/api/v1/analytics/summary",
            params={"provider": sqli, "model": sqli, "app_name": sqli},
            headers={"Authorization": f"Bearer {tok_a}"},
        )
        assert r_sqli.status_code == 200
        assert r_sqli.json()["current"]["requests"] == 0
    assert (
        db_session.scalar(
            select(func.count(UsageEvent.id)).where(UsageEvent.workspace_id == ws_a.id)
        )
        == 13
    )


def test_analytics_statement_timeout_and_503_handler(
    analytics_client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify SHOW statement_timeout, AnalyticsTimeout trigger on pg_sleep, and HTTP 503 handler."""
    _, _, tok = _mk_ws_user(db_session, email="timeout_admin@example.com")
    monkeypatch.setattr(analytics_queries, "ANALYTICS_STATEMENT_TIMEOUT", "50ms")

    with analytics_queries.analytics_query(db_session):
        active_timeout = db_session.execute(text("SHOW statement_timeout")).scalar_one()
        assert active_timeout == "50ms"

    with pytest.raises(analytics_queries.AnalyticsTimeout):
        with analytics_queries.analytics_query(db_session):
            db_session.execute(text("SELECT pg_sleep(1)"))

    # Verify HTTP 503 {"detail": "Analytics query timed out"} via FastAPI exception handler
    def raise_timeout(*args: object, **kwargs: object) -> object:
        raise analytics_queries.AnalyticsTimeout("timed out")

    monkeypatch.setattr("app.modules.analytics.router.get_summary", raise_timeout)
    resp = analytics_client.get(
        "/api/v1/analytics/summary",
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert resp.status_code == 503
    assert resp.json() == {"detail": "Analytics query timed out"}


def test_analytics_source_contains_no_float_applied_to_money() -> None:
    """Static source scan guaranteeing float() is never applied to monetary values in analytics."""
    for rel in ["app/modules/analytics/queries.py", "app/modules/analytics/service.py"]:
        src_path = Path(__file__).resolve().parents[1] / rel
        tree = ast.parse(src_path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == "float"
            ):
                call_src = ast.unparse(node)
                for forbidden in ("cost", "usd", "price", "baseline"):
                    assert forbidden not in call_src.lower(), (
                        f"float() on money in {rel}: {call_src}"
                    )
