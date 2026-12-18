"""Tests for alert evaluator logic, lifecycle, deduplication, RBAC, tenant isolation, and worker."""

import uuid
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.alerts.evaluator import (
    build_dedupe_key,
    compare_threshold,
    decide_alert_transition,
    format_alert_summary,
)
from app.modules.alerts.models import Alert
from app.modules.audit.models import AuditLog
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace
from app.worker import create_scheduler, run_alert_evaluation_cycle


def _create_ws_user(
    db: Session,
    *,
    email: str,
    role: str = Role.ADMIN.value,
) -> tuple[Workspace, User, str]:
    ws = Workspace(name="Alerts WS", slug=f"alerts-ws-{uuid.uuid4().hex[:6]}")
    db.add(ws)
    db.flush()
    user = User(
        workspace_id=ws.id,
        email=email.lower(),
        password_hash=hash_password("AlertsPass123!"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    tok, _ = create_access_token(user.id)
    return ws, user, tok


def _add_viewer(db: Session, *, workspace_id: uuid.UUID, email: str) -> tuple[User, str]:
    viewer = User(
        workspace_id=workspace_id,
        email=email.lower(),
        password_hash=hash_password("ViewerPass123!"),
        role=Role.VIEWER.value,
        is_active=True,
    )
    db.add(viewer)
    db.commit()
    tok, _ = create_access_token(viewer.id)
    return viewer, tok


def _add_usage_event(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    occurred_at: datetime,
    provider: str = "openai",
    model: str = "gpt-4o-mini",
    status: str = "success",
    latency_ms: int = 120,
    estimated_cost_usd: Decimal | None = Decimal("0.01000000"),
) -> None:
    event = UsageEvent(
        workspace_id=workspace_id,
        occurred_at=occurred_at,
        app_name="alerts-test-app",
        provider=provider,
        model=model,
        input_tokens=100,
        output_tokens=50,
        total_tokens=150,
        token_source="measured",
        latency_ms=latency_ms,
        status=status,
        error_type="timeout" if status == "error" else None,
        estimated_cost_usd=estimated_cost_usd,
        cost_basis="list_price" if estimated_cost_usd is not None else "none",
    )
    db.add(event)


@pytest.fixture
def alert_client(db_session: Session) -> Generator[TestClient]:
    """TestClient bound to the transactional test db_session."""
    get_settings.cache_clear()
    reset_db_connections()
    base = get_settings()
    override_settings = Settings(
        app_env=base.app_env,
        postgres_user=base.postgres_user,
        postgres_password=base.postgres_password,
        postgres_db=base.postgres_db,
        postgres_host=base.postgres_host,
        postgres_port=base.postgres_port,
        jwt_secret_key=base.jwt_secret_key,
    )
    app = create_app(override_settings)
    app.dependency_overrides[get_settings] = lambda: override_settings
    app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(app) as test_client:
        yield test_client
    get_settings.cache_clear()
    reset_db_connections()


def test_pure_evaluator_comparisons_dedupe_and_transitions() -> None:
    """Verify pure Decimal comparisons, dedupe key formatting, and state transitions."""
    rule_id = uuid.UUID("11111111-1111-1111-1111-111111111111")
    assert (
        build_dedupe_key(rule_id=rule_id, scope_provider=None, scope_model=None)
        == f"rule:{rule_id}:p:*:m:*"
    )
    assert (
        build_dedupe_key(rule_id=rule_id, scope_provider="openai", scope_model="gpt-4o")
        == f"rule:{rule_id}:p:openai:m:gpt-4o"
    )

    assert compare_threshold(Decimal("0.06"), "gt", Decimal("0.05")) is True
    assert compare_threshold(Decimal("0.05"), "gt", Decimal("0.05")) is False
    assert compare_threshold(Decimal("0.05"), "gte", Decimal("0.05")) is True
    assert compare_threshold(Decimal("1.00000000"), "eq", Decimal("1")) is True
    with pytest.raises(ValueError, match="Unsupported alert comparator"):
        compare_threshold(Decimal("1"), "lt", Decimal("2"))

    assert decide_alert_transition(breached=True, existing_firing=False) == "fire"
    assert decide_alert_transition(breached=True, existing_firing=True) == "keep_firing"
    assert decide_alert_transition(breached=False, existing_firing=True) == "resolve"
    assert decide_alert_transition(breached=False, existing_firing=False) == "noop"

    summary = format_alert_summary(
        rule_name="High Error Rate",
        metric="error_rate",
        comparator="gte",
        observed=Decimal("0.25000000"),
        threshold=Decimal("0.05000000"),
    )
    assert summary == "High Error Rate: error_rate is 0.25000000 (threshold >= 0.05000000)"


def test_alert_rules_crud_rbac_and_tenant_isolation(
    alert_client: TestClient,
    db_session: Session,
) -> None:
    """Verify rule CRUD, viewer RBAC, payload validation, audit logs, and cross-tenant 404."""
    ws_a, admin_a, tok_a = _create_ws_user(db_session, email="alerts-admin-a@example.com")
    _, viewer_tok_a = _add_viewer(
        db_session, workspace_id=ws_a.id, email="alerts-viewer-a@example.com"
    )
    _, _, tok_b = _create_ws_user(db_session, email="alerts-admin-b@example.com")

    headers_a = {"Authorization": f"Bearer {tok_a}"}
    headers_viewer_a = {"Authorization": f"Bearer {viewer_tok_a}"}
    headers_b = {"Authorization": f"Bearer {tok_b}"}

    # Unauthenticated fails closed
    assert alert_client.get("/api/v1/alerts/rules").status_code == 401
    assert alert_client.get("/api/v1/alerts").status_code == 401
    assert alert_client.get("/api/v1/alerts/summary").status_code == 401

    # Invalid payloads rejected
    assert (
        alert_client.post(
            "/api/v1/alerts/rules",
            headers=headers_a,
            json={
                "name": "Bad rule",
                "metric": "error_rate",
                "comparator": "gt",
                "threshold": "-0.1",
                "window_minutes": 60,
                "severity": "warning",
            },
        ).status_code
        == 422
    )
    assert (
        alert_client.post(
            "/api/v1/alerts/rules",
            headers=headers_a,
            json={
                "name": "Bad window",
                "metric": "error_rate",
                "comparator": "gt",
                "threshold": "0.1",
                "window_minutes": 0,
                "severity": "warning",
            },
        ).status_code
        == 422
    )

    # Admin creates rule
    create_resp = alert_client.post(
        "/api/v1/alerts/rules",
        headers=headers_a,
        json={
            "name": "OpenAI error rate > 5%",
            "metric": "error_rate",
            "comparator": "gt",
            "threshold": "0.05",
            "window_minutes": 60,
            "scope_provider": "OpenAI",
            "scope_model": "gpt-4o",
            "severity": "critical",
        },
    )
    assert create_resp.status_code == 201
    rule = create_resp.json()
    rule_id = rule["id"]
    assert rule["threshold"] == "0.05000000"
    assert rule["scope_provider"] == "openai"
    assert rule["scope_model"] == "gpt-4o"
    assert rule["created_by_user_id"] == str(admin_a.id)

    # Viewer can read rules, alerts, and summary, but cannot mutate/evaluate/acknowledge
    assert alert_client.get("/api/v1/alerts/rules", headers=headers_viewer_a).status_code == 200
    assert alert_client.get("/api/v1/alerts", headers=headers_viewer_a).status_code == 200
    assert alert_client.get("/api/v1/alerts/summary", headers=headers_viewer_a).status_code == 200
    assert (
        alert_client.post(
            "/api/v1/alerts/rules",
            headers=headers_viewer_a,
            json={
                "name": "Viewer forbidden",
                "metric": "error_rate",
                "comparator": "gt",
                "threshold": "0.1",
                "window_minutes": 60,
                "severity": "info",
            },
        ).status_code
        == 403
    )
    assert (
        alert_client.patch(
            f"/api/v1/alerts/rules/{rule_id}",
            headers=headers_viewer_a,
            json={"is_enabled": False},
        ).status_code
        == 403
    )
    assert (
        alert_client.delete(
            f"/api/v1/alerts/rules/{rule_id}",
            headers=headers_viewer_a,
        ).status_code
        == 403
    )
    assert alert_client.post("/api/v1/alerts/evaluate", headers=headers_viewer_a).status_code == 403

    # Workspace B cannot see, update, or delete Workspace A rule (404)
    assert alert_client.get("/api/v1/alerts/rules", headers=headers_b).json() == []
    assert (
        alert_client.patch(
            f"/api/v1/alerts/rules/{rule_id}",
            headers=headers_b,
            json={"threshold": "0.2"},
        ).status_code
        == 404
    )
    assert (
        alert_client.delete(f"/api/v1/alerts/rules/{rule_id}", headers=headers_b).status_code == 404
    )

    # Admin updates & deletes rule
    patch_resp = alert_client.patch(
        f"/api/v1/alerts/rules/{rule_id}",
        headers=headers_a,
        json={"threshold": "0.1", "is_enabled": False},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["threshold"] == "0.10000000"
    assert patch_resp.json()["is_enabled"] is False

    del_resp = alert_client.delete(f"/api/v1/alerts/rules/{rule_id}", headers=headers_a)
    assert del_resp.status_code == 204
    assert alert_client.get("/api/v1/alerts/rules", headers=headers_a).json() == []

    actions = list(
        db_session.scalars(
            select(AuditLog.action)
            .where(AuditLog.workspace_id == ws_a.id)
            .order_by(AuditLog.created_at.asc())
        ).all()
    )
    assert "alert_rule.create" in actions
    assert "alert_rule.update" in actions
    assert "alert_rule.delete" in actions


def test_alert_lifecycle_fire_dedupe_acknowledge_and_resolve(
    alert_client: TestClient,
    db_session: Session,
) -> None:
    """Verify fire -> dedupe -> acknowledge -> resolve -> re-fire lifecycle and summary counts."""
    ws, _, tok = _create_ws_user(db_session, email="lifecycle@example.com")
    ws_other, _, tok_other = _create_ws_user(db_session, email="lifecycle-other@example.com")
    _, viewer_tok = _add_viewer(
        db_session, workspace_id=ws.id, email="lifecycle-viewer@example.com"
    )
    headers = {"Authorization": f"Bearer {tok}"}
    headers_other = {"Authorization": f"Bearer {tok_other}"}
    headers_viewer = {"Authorization": f"Bearer {viewer_tok}"}

    rule_resp = alert_client.post(
        "/api/v1/alerts/rules",
        headers=headers,
        json={
            "name": "High Error Rate",
            "metric": "error_rate",
            "comparator": "gt",
            "threshold": "0.25",
            "window_minutes": 10,
            "scope_provider": "openai",
            "severity": "critical",
        },
    )
    assert rule_resp.status_code == 201
    rule_id = rule_resp.json()["id"]

    now = datetime.now(UTC)
    # 1 error + 1 success for openai => 50% error rate > 25%
    _add_usage_event(
        db_session,
        workspace_id=ws.id,
        occurred_at=now - timedelta(minutes=2),
        provider="openai",
        status="error",
    )
    _add_usage_event(
        db_session,
        workspace_id=ws.id,
        occurred_at=now - timedelta(minutes=2),
        provider="openai",
        status="success",
    )
    # Other provider traffic should NOT affect scoped rule
    _add_usage_event(
        db_session,
        workspace_id=ws.id,
        occurred_at=now - timedelta(minutes=2),
        provider="anthropic",
        status="success",
    )
    # Other workspace error should NOT affect ws
    _add_usage_event(
        db_session,
        workspace_id=ws_other.id,
        occurred_at=now - timedelta(minutes=2),
        provider="openai",
        status="error",
    )
    db_session.commit()

    # Pass 1: fires 1 alert
    eval1 = alert_client.post("/api/v1/alerts/evaluate", headers=headers)
    assert eval1.status_code == 200
    assert eval1.json() == {
        "evaluated_rules": 1,
        "fired": 1,
        "kept_firing": 0,
        "resolved": 0,
        "noop": 0,
    }

    summary1 = alert_client.get("/api/v1/alerts/summary", headers=headers).json()
    assert summary1 == {
        "firing_count": 1,
        "unacknowledged_firing_count": 1,
        "critical_firing_count": 1,
    }

    alerts1 = alert_client.get("/api/v1/alerts", headers=headers).json()
    assert len(alerts1) == 1
    alert_id = alerts1[0]["id"]
    assert alerts1[0]["rule_id"] == rule_id
    assert alerts1[0]["status"] == "firing"
    assert alerts1[0]["observed_value"] == "0.50000000"
    assert alerts1[0]["acknowledged_at"] is None

    # Pass 2: add another error => error rate becomes 2/3 = 0.66666667, MUST dedupe (keep_firing)
    _add_usage_event(
        db_session,
        workspace_id=ws.id,
        occurred_at=datetime.now(UTC) - timedelta(minutes=1),
        provider="openai",
        status="error",
    )
    db_session.commit()

    eval2 = alert_client.post("/api/v1/alerts/evaluate", headers=headers)
    assert eval2.status_code == 200
    assert eval2.json()["fired"] == 0
    assert eval2.json()["kept_firing"] == 1

    alerts2 = alert_client.get("/api/v1/alerts?status=firing", headers=headers).json()
    assert len(alerts2) == 1
    assert alerts2[0]["id"] == alert_id
    assert alerts2[0]["observed_value"] == "0.66666667"

    # Viewer cannot acknowledge; other tenant gets 404; admin acknowledges
    assert (
        alert_client.post(
            f"/api/v1/alerts/{alert_id}/acknowledge", headers=headers_viewer
        ).status_code
        == 403
    )
    assert (
        alert_client.post(
            f"/api/v1/alerts/{alert_id}/acknowledge", headers=headers_other
        ).status_code
        == 404
    )
    ack_resp = alert_client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=headers)
    assert ack_resp.status_code == 200
    assert ack_resp.json()["acknowledged_at"] is not None

    # Summary drops unacknowledged_firing_count to 0 while keeping firing_count=1
    summary2 = alert_client.get("/api/v1/alerts/summary", headers=headers).json()
    assert summary2 == {
        "firing_count": 1,
        "unacknowledged_firing_count": 0,
        "critical_firing_count": 1,
    }

    # Add 8 successes => 2 errors / 11 total = 0.18181818 <= 0.25 => resolves!
    for _ in range(8):
        _add_usage_event(
            db_session,
            workspace_id=ws.id,
            occurred_at=datetime.now(UTC) - timedelta(seconds=15),
            provider="openai",
            status="success",
        )
    db_session.commit()

    eval3 = alert_client.post("/api/v1/alerts/evaluate", headers=headers)
    assert eval3.status_code == 200
    assert eval3.json()["resolved"] == 1

    assert alert_client.get("/api/v1/alerts?status=firing", headers=headers).json() == []
    resolved_list = alert_client.get("/api/v1/alerts?status=resolved", headers=headers).json()
    assert len(resolved_list) == 1
    assert resolved_list[0]["id"] == alert_id
    assert resolved_list[0]["resolved_at"] is not None
    assert alert_client.get("/api/v1/alerts/summary", headers=headers).json() == {
        "firing_count": 0,
        "unacknowledged_firing_count": 0,
        "critical_firing_count": 0,
    }

    actions = list(
        db_session.scalars(select(AuditLog.action).where(AuditLog.workspace_id == ws.id)).all()
    )
    assert "alert.acknowledge" in actions
    assert "alert.evaluate" in actions


def test_latency_cost_and_provider_unhealthy_metrics_and_worker(
    alert_client: TestClient,
    db_session: Session,
) -> None:
    """Verify latency_p95_ms, cost_usd_daily, provider_unhealthy rules and worker execution."""
    ws, _, tok = _create_ws_user(db_session, email="metrics-worker@example.com")
    headers = {"Authorization": f"Bearer {tok}"}

    for payload in (
        {
            "name": "P95 Latency Spike",
            "metric": "latency_p95_ms",
            "comparator": "gte",
            "threshold": "500",
            "window_minutes": 60,
            "severity": "warning",
        },
        {
            "name": "Daily Spend Cap",
            "metric": "cost_usd_daily",
            "comparator": "gt",
            "threshold": "1.25",
            "window_minutes": 1440,
            "severity": "info",
        },
        {
            "name": "Provider Down",
            "metric": "provider_unhealthy",
            "comparator": "gte",
            "threshold": "1",
            "window_minutes": 60,
            "scope_provider": "ollama",
            "severity": "critical",
        },
    ):
        r = alert_client.post("/api/v1/alerts/rules", headers=headers, json=payload)
        assert r.status_code == 201

    now = datetime.now(UTC)
    _add_usage_event(
        db_session,
        workspace_id=ws.id,
        occurred_at=now - timedelta(minutes=5),
        status="success",
        latency_ms=650,
        estimated_cost_usd=Decimal("0.90000000"),
    )
    _add_usage_event(
        db_session,
        workspace_id=ws.id,
        occurred_at=now - timedelta(minutes=5),
        status="success",
        latency_ms=700,
        estimated_cost_usd=Decimal("0.60000000"),
    )
    # Add an unhealthy Ollama provider connection and probe result
    conn = ProviderConnection(
        workspace_id=ws.id,
        name="Local Ollama",
        provider_type="ollama",
        base_url="http://127.0.0.1:11434",
        is_enabled=True,
    )
    db_session.add(conn)
    db_session.flush()
    db_session.add(
        ProviderHealthCheck(
            workspace_id=ws.id,
            provider_connection_id=conn.id,
            status="unhealthy",
            latency_ms=None,
            error_type="ConnectError",
            checked_at=now - timedelta(minutes=1),
        )
    )
    db_session.commit()

    @contextmanager
    def _session_ctx() -> Generator[Session]:
        yield db_session

    evaluated_workspaces = run_alert_evaluation_cycle(session_factory=_session_ctx, now=now)
    assert evaluated_workspaces >= 1

    alerts = alert_client.get("/api/v1/alerts?status=firing", headers=headers).json()
    by_metric = {item["metric"]: item for item in alerts}
    assert set(by_metric.keys()) == {"latency_p95_ms", "cost_usd_daily", "provider_unhealthy"}
    assert Decimal(by_metric["latency_p95_ms"]["observed_value"]) >= Decimal("650")
    assert by_metric["cost_usd_daily"]["observed_value"] == "1.50000000"
    assert by_metric["provider_unhealthy"]["observed_value"] == "1.00000000"

    # Worker scheduler includes both jobs
    scheduler = create_scheduler(session_factory=_session_ctx)
    job_ids = {job.id for job in scheduler.get_jobs()}
    assert {"provider_health_check_cycle", "alert_evaluation_cycle"}.issubset(job_ids)
    assert db_session.scalars(select(Alert).where(Alert.workspace_id == ws.id)).all()
