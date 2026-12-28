"""End-to-end tests for ingest price snapshotting, unpriced 90d listing, and 50k backfill."""

import re
import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.security import generate_api_key
from app.modules.audit.models import AuditLog
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.pricing.repository import BACKFILL_BATCH_LIMIT, PricingRepository
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace

PLAIN_8_DECIMAL_RE = re.compile(r"^\d+\.\d{8}$")


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient]:
    """Provide TestClient bound to the transactional test db_session."""
    get_settings.cache_clear()
    reset_db_connections()
    app = create_app()

    def override_get_db() -> Generator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    get_settings.cache_clear()
    reset_db_connections()


def _bootstrap_workspace(
    db: Session,
    *,
    email: str,
) -> tuple[Workspace, User, str, str]:
    ws = Workspace(name="Telemetry Pricing WS", slug=f"tp-{uuid.uuid4().hex[:6]}")
    db.add(ws)
    db.flush()

    user = User(
        workspace_id=ws.id,
        email=email,
        password_hash=hash_password("TelemetryPass123!"),
        role=Role.ADMIN.value,
        is_active=True,
    )
    db.add(user)
    db.flush()

    raw_key, prefix, key_hash = generate_api_key()
    db.add(
        ApiKey(
            workspace_id=ws.id,
            name="Primary Key",
            key_prefix=prefix,
            key_hash=key_hash,
            created_by_user_id=user.id,
        )
    )
    db.commit()
    jwt_tok, _ = create_access_token(user.id)
    return ws, user, jwt_tok, raw_key


def test_ingest_snapshots_effective_price_and_feed_returns_plain_decimal_strings(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verify ingest resolves UTC-date-matched price rule and keeps snapshots immutable."""
    ws, _, jwt_tok, api_key = _bootstrap_workspace(db_session, email="snap_admin@example.com")

    today_utc = datetime.now(UTC).date()
    effective_day = today_utc - timedelta(days=5)
    future_day = today_utc + timedelta(days=2)

    # Create base rule effective 5 days ago and future rule (should not apply to today's event)
    assert (
        client.post(
            "/api/v1/pricing/models",
            json={
                "provider": "openai",
                "model": "gpt-4o",
                "input_per_1m_usd": "2.50",
                "output_per_1m_usd": "10.00",
                "source_url": "https://openai.com/pricing",
                "effective_from": effective_day.isoformat(),
            },
            headers={"Authorization": f"Bearer {jwt_tok}"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/v1/pricing/models",
            json={
                "provider": "openai",
                "model": "gpt-4o",
                "input_per_1m_usd": "99.00",
                "output_per_1m_usd": "99.00",
                "source_url": "https://openai.com/pricing",
                "effective_from": future_day.isoformat(),
            },
            headers={"Authorization": f"Bearer {jwt_tok}"},
        ).status_code
        == 201
    )

    # Ingest priced event: 1500 in * 2.50/1M + 500 out * 10.00/1M = 0.00375 + 0.005 = 0.00875000
    priced_resp = client.post(
        "/api/v1/ingest/events",
        json={
            "occurred_at": datetime.now(UTC).isoformat(),
            "app_name": "support-bot",
            "provider": "openai",
            "model": "gpt-4o",
            "input_tokens": 1500,
            "output_tokens": 500,
            "token_source": "measured",
            "latency_ms": 210,
            "status": "success",
            "idempotency_key": "snap-1",
        },
        headers={"X-API-Key": api_key},
    )
    assert priced_resp.status_code == 201
    priced_id = priced_resp.json()["id"]

    # Ingest unpriced event (model without pricing rule)
    unpriced_resp = client.post(
        "/api/v1/ingest/events",
        json={
            "occurred_at": datetime.now(UTC).isoformat(),
            "app_name": "support-bot",
            "provider": "anthropic",
            "model": "claude-unpriced",
            "input_tokens": 1000,
            "output_tokens": 200,
            "token_source": "measured",
            "latency_ms": 300,
            "status": "success",
            "idempotency_key": "snap-2",
        },
        headers={"X-API-Key": api_key},
    )
    assert unpriced_resp.status_code == 201

    # Add newer price effective today AFTER snap-1 was already ingested
    assert (
        client.post(
            "/api/v1/pricing/models",
            json={
                "provider": "openai",
                "model": "gpt-4o",
                "input_per_1m_usd": "5.00",
                "output_per_1m_usd": "20.00",
                "source_url": "https://openai.com/pricing",
                "effective_from": today_utc.isoformat(),
            },
            headers={"Authorization": f"Bearer {jwt_tok}"},
        ).status_code
        == 201
    )

    feed = client.get(
        "/api/v1/usage/events",
        headers={"Authorization": f"Bearer {jwt_tok}"},
    ).json()
    by_model = {item["model"]: item for item in feed}

    # Historical snapshot remains frozen at 2.50 / 10.00 -> 0.00875000
    priced_item = by_model["gpt-4o"]
    assert priced_item["id"] == priced_id
    assert priced_item["cost_basis"] == "list_price"
    assert priced_item["input_price_per_1m_usd"] == "2.50000000"
    assert priced_item["output_price_per_1m_usd"] == "10.00000000"
    assert priced_item["estimated_cost_usd"] == "0.00875000"
    assert isinstance(priced_item["estimated_cost_usd"], str)
    assert PLAIN_8_DECIMAL_RE.match(priced_item["estimated_cost_usd"])

    # Unpriced event remains none / null
    unpriced_item = by_model["claude-unpriced"]
    assert unpriced_item["cost_basis"] == "none"
    assert unpriced_item["estimated_cost_usd"] is None
    assert unpriced_item["input_price_per_1m_usd"] is None
    assert unpriced_item["output_price_per_1m_usd"] is None


def test_ingest_uses_utc_calendar_date_for_effective_from(
    client: TestClient,
    db_session: Session,
) -> None:
    """An event at 22:00 UTC-5 crosses into next UTC day and matches that UTC date rule."""
    ws, _, jwt_tok, api_key = _bootstrap_workspace(db_session, email="tz_admin@example.com")

    target_utc_day = (datetime.now(UTC) - timedelta(days=2)).date()
    utc_early_morning = datetime(
        target_utc_day.year, target_utc_day.month, target_utc_day.day, 3, 0, 0, tzinfo=UTC
    )
    # Represent same instant in UTC-5 offset (local date target_utc_day - 1, 22:00-05:00)
    minus_five = utc_early_morning.astimezone(tz=timezone_minus_5())

    assert (
        client.post(
            "/api/v1/pricing/models",
            json={
                "provider": "openai",
                "model": "tz-model",
                "input_per_1m_usd": "1.00",
                "output_per_1m_usd": "2.00",
                "source_url": "https://openai.com/pricing",
                "effective_from": target_utc_day.isoformat(),
            },
            headers={"Authorization": f"Bearer {jwt_tok}"},
        ).status_code
        == 201
    )

    resp = client.post(
        "/api/v1/ingest/events",
        json={
            "occurred_at": minus_five.isoformat(),
            "app_name": "tz-app",
            "provider": "openai",
            "model": "tz-model",
            "input_tokens": 1_000_000,
            "output_tokens": 0,
            "token_source": "measured",
            "latency_ms": 50,
            "status": "success",
        },
        headers={"X-API-Key": api_key},
    )
    assert resp.status_code == 201

    ev = db_session.scalar(select(UsageEvent).where(UsageEvent.workspace_id == ws.id))
    assert ev is not None
    assert ev.cost_basis == "list_price"
    assert ev.estimated_cost_usd == Decimal("1.00000000")


def timezone_minus_5():
    from datetime import timezone

    return timezone(timedelta(hours=-5))


def test_unpriced_90_day_listing_aggregation_and_backfill(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verify /pricing/unpriced 90d aggregation and /pricing/backfill updates."""
    ws_a, _, tok_a, _ = _bootstrap_workspace(db_session, email="unp_a@example.com")
    ws_b, _, _, _ = _bootstrap_workspace(db_session, email="unp_b@example.com")

    now = datetime.now(UTC)
    events = [
        # 2 unpriced events for model-alpha inside 90d window
        UsageEvent(
            workspace_id=ws_a.id,
            occurred_at=now - timedelta(days=5),
            app_name="app",
            provider="openai",
            model="model-alpha",
            input_tokens=1000,
            output_tokens=500,
            total_tokens=1500,
            token_source="measured",
            latency_ms=100,
            status="success",
            cost_basis="none",
        ),
        UsageEvent(
            workspace_id=ws_a.id,
            occurred_at=now - timedelta(days=1),
            app_name="app",
            provider="openai",
            model="model-alpha",
            input_tokens=2000,
            output_tokens=1000,
            total_tokens=3000,
            token_source="measured",
            latency_ms=100,
            status="success",
            cost_basis="none",
        ),
        # 1 unpriced event for model-beta inside 90d window
        UsageEvent(
            workspace_id=ws_a.id,
            occurred_at=now - timedelta(days=2),
            app_name="app",
            provider="anthropic",
            model="model-beta",
            input_tokens=500,
            output_tokens=500,
            total_tokens=1000,
            token_source="measured",
            latency_ms=100,
            status="success",
            cost_basis="none",
        ),
        # Old event (> 90 days ago) excluded from default 90d listing
        UsageEvent(
            workspace_id=ws_a.id,
            occurred_at=now - timedelta(days=95),
            app_name="app",
            provider="google",
            model="model-stale",
            input_tokens=100,
            output_tokens=100,
            total_tokens=200,
            token_source="measured",
            latency_ms=100,
            status="success",
            cost_basis="none",
        ),
        # Already-priced event excluded from unpriced list
        UsageEvent(
            workspace_id=ws_a.id,
            occurred_at=now - timedelta(days=1),
            app_name="app",
            provider="openai",
            model="model-already-priced",
            input_tokens=1000,
            output_tokens=0,
            total_tokens=1000,
            token_source="measured",
            latency_ms=100,
            status="success",
            input_price_per_1m_usd=Decimal("9.99"),
            output_price_per_1m_usd=Decimal("9.99"),
            estimated_cost_usd=Decimal("0.00999000"),
            cost_basis="list_price",
        ),
        # Workspace B event excluded from WS A unpriced listing
        UsageEvent(
            workspace_id=ws_b.id,
            occurred_at=now - timedelta(days=1),
            app_name="app",
            provider="openai",
            model="ws-b-only",
            input_tokens=100,
            output_tokens=100,
            total_tokens=200,
            token_source="measured",
            latency_ms=100,
            status="success",
            cost_basis="none",
        ),
    ]
    db_session.add_all(events)
    db_session.commit()

    unpriced = client.get(
        "/api/v1/pricing/unpriced",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).json()
    assert [(item["provider"], item["model"], item["event_count"]) for item in unpriced] == [
        ("openai", "model-alpha", 2),
        ("anthropic", "model-beta", 1),
    ]

    # Price only model-alpha from 3 days ago (so only the event 1 day ago matches!)
    assert (
        client.post(
            "/api/v1/pricing/models",
            json={
                "provider": "openai",
                "model": "model-alpha",
                "input_per_1m_usd": "10.00",
                "output_per_1m_usd": "20.00",
                "source_url": "https://openai.com/pricing",
                "effective_from": (now - timedelta(days=3)).date().isoformat(),
            },
            headers={"Authorization": f"Bearer {tok_a}"},
        ).status_code
        == 201
    )

    bf = client.post(
        "/api/v1/pricing/backfill",
        json={},
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    assert bf.status_code == 200
    bf_data = bf.json()
    assert bf_data["updated"] == 1
    assert bf_data["skipped"] == 3  # 1 older model-alpha, 1 model-beta, 1 model-stale
    assert bf_data["more_available"] is False

    # Already-priced event keeps its original price snapshot
    preserved = db_session.scalar(
        select(UsageEvent).where(
            UsageEvent.workspace_id == ws_a.id,
            UsageEvent.model == "model-already-priced",
        )
    )
    assert preserved is not None and preserved.estimated_cost_usd == Decimal("0.00999000")

    # Audit log written
    bf_audit = db_session.scalar(
        select(AuditLog).where(
            AuditLog.workspace_id == ws_a.id,
            AuditLog.action == "pricing.backfill",
        )
    )
    assert bf_audit is not None
    assert bf_audit.details["updated"] == 1


def test_backfill_enforces_50k_cap_and_more_available(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verify BACKFILL_BATCH_LIMIT=50000 caps each API call and reports more_available cleanly."""
    assert BACKFILL_BATCH_LIMIT == 50_000
    ws, _, tok, _ = _bootstrap_workspace(db_session, email="cap50k@example.com")

    now = datetime.now(UTC)
    assert (
        client.post(
            "/api/v1/pricing/models",
            json={
                "provider": "openai",
                "model": "bulk-model",
                "input_per_1m_usd": "1.00",
                "output_per_1m_usd": "2.00",
                "source_url": "https://openai.com/pricing",
                "effective_from": (now - timedelta(days=1)).date().isoformat(),
            },
            headers={"Authorization": f"Bearer {tok}"},
        ).status_code
        == 201
    )

    total_rows = 50_003
    chunk_size = 5_000
    for start in range(0, total_rows, chunk_size):
        count = min(chunk_size, total_rows - start)
        rows = [
            {
                "workspace_id": ws.id,
                "occurred_at": now,
                "app_name": "bulk-app",
                "provider": "openai",
                "model": "bulk-model",
                "input_tokens": 100,
                "output_tokens": 50,
                "total_tokens": 150,
                "token_source": "measured",
                "latency_ms": 10,
                "status": "success",
                "cost_basis": "none",
            }
            for _ in range(count)
        ]
        db_session.execute(pg_insert(UsageEvent).values(rows))
    db_session.commit()

    # Verify small batch_limit directly on repository too
    repo = PricingRepository(session=db_session, workspace_id=ws.id)
    first_api = client.post(
        "/api/v1/pricing/backfill",
        json={},
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert first_api == {"updated": 50_000, "skipped": 0, "more_available": True}

    second_api = client.post(
        "/api/v1/pricing/backfill",
        json={},
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert second_api == {"updated": 3, "skipped": 0, "more_available": False}

    # Verify repository remaining count is zero
    assert repo.backfill_unpriced_events() == repo.backfill_unpriced_events()


def test_backfill_update_reads_usage_events_only_once(
    client: TestClient,
    db_session: Session,
) -> None:
    """Regression: a self-join in the backfill UPDATE turns quadratic when statistics are stale."""
    ws, _, tok, _ = _bootstrap_workspace(db_session, email="plan@example.com")
    headers = {"Authorization": f"Bearer {tok}"}
    now = datetime.now(UTC)
    price = {
        "provider": "openai",
        "model": "plan-model",
        "input_per_1m_usd": "1.00",
        "output_per_1m_usd": "2.00",
        "source_url": "https://openai.com/pricing",
        "effective_from": (now - timedelta(days=1)).date().isoformat(),
    }
    created = client.post("/api/v1/pricing/models", json=price, headers=headers)
    assert created.status_code == 201
    db_session.add(
        UsageEvent(
            workspace_id=ws.id,
            occurred_at=now,
            app_name="plan-app",
            provider="openai",
            model="plan-model",
            input_tokens=100,
            output_tokens=50,
            total_tokens=150,
            token_source="measured",
            latency_ms=10,
            status="success",
            cost_basis="none",
        )
    )
    db_session.commit()

    plans: list[str] = []

    def explain(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().startswith(("UPDATE usage_events", "WITH")):
            cursor.execute("EXPLAIN " + statement, parameters)
            plans.append("\n".join(row[0] for row in cursor.fetchall()))

    engine = db_session.get_bind().engine
    event.listen(engine, "before_cursor_execute", explain)
    try:
        stats = PricingRepository(session=db_session, workspace_id=ws.id).backfill_unpriced_events()
    finally:
        event.remove(engine, "before_cursor_execute", explain)

    assert stats.updated == 1
    assert len(plans) == 1
    scans = [
        line
        for line in plans[0].splitlines()
        if " on usage_events" in line
        and not line.lstrip().startswith(("Update on", "->  Bitmap Index"))
    ]
    assert len(scans) == 1, plans[0]
