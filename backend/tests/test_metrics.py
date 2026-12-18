"""Tests for Prometheus metrics, route normalization, auth, privacy, and provisioning."""

import json
import secrets
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient
from prometheus_client.parser import text_string_to_metric_families
from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db, reset_db_connections
from app.core.metrics import record_alert_evaluation, record_provider_health_check
from app.main import create_app
from app.modules.api_keys.security import generate_api_key
from app.modules.api_keys.service import create_api_key
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.workspaces.models import Workspace


def _make_metrics_client(
    db_session: Session,
    *,
    metrics_auth_token: str | None = None,
) -> TestClient:
    base = get_settings()
    override_settings = Settings(
        app_env=base.app_env,
        postgres_user=base.postgres_user,
        postgres_password=base.postgres_password,
        postgres_db=base.postgres_db,
        postgres_host=base.postgres_host,
        postgres_port=base.postgres_port,
        jwt_secret_key=base.jwt_secret_key,
        metrics_auth_token=SecretStr(metrics_auth_token) if metrics_auth_token else None,
    )
    app = create_app(override_settings)
    app.dependency_overrides[get_settings] = lambda: override_settings
    app.dependency_overrides[get_db] = lambda: db_session
    return TestClient(app)


def _sample_value(
    metrics_text: str,
    sample_name: str,
    expected_labels: dict[str, str],
) -> float:
    for family in text_string_to_metric_families(metrics_text):
        for sample in family.samples:
            if sample.name == sample_name and sample.labels == expected_labels:
                return float(sample.value)
    return 0.0


def test_metrics_format_normalized_routes_ingest_and_no_pii(
    client: TestClient,
    db_session: Session,
) -> None:
    """Verify /metrics format, route normalization, counters, and zero PII leakage."""
    del client  # use db-backed override client below
    ws = Workspace(name="Metrics WS", slug=f"metrics-ws-{uuid.uuid4().hex[:6]}")
    db_session.add(ws)
    db_session.flush()
    user_email = f"metrics-{uuid.uuid4().hex[:6]}@example.com"
    admin = User(
        workspace_id=ws.id,
        email=user_email,
        password_hash=hash_password("MetricsPass123!"),
        role=Role.ADMIN.value,
        is_active=True,
    )
    db_session.add(admin)
    db_session.commit()
    token, _ = create_access_token(admin.id)

    _created_key, raw_api_key = _create_test_api_key(db_session, admin)
    unknown_user_uuid = str(uuid.uuid4())
    unmatched_probe = f"/nonexistent-probe-{uuid.uuid4().hex}"

    with _make_metrics_client(db_session, metrics_auth_token=None) as test_client:
        before_text = test_client.get("/metrics").text
        before_users_404 = _sample_value(
            before_text,
            "kestrel_http_requests_total",
            {"method": "GET", "path_template": "/api/v1/users/{user_id}", "status_code": "404"},
        )
        before_unmatched_404 = _sample_value(
            before_text,
            "kestrel_http_requests_total",
            {"method": "GET", "path_template": "unmatched", "status_code": "404"},
        )
        before_ingest_success = _sample_value(
            before_text,
            "kestrel_ingest_events_total",
            {"provider": "openai", "status": "success"},
        )
        before_ingest_dup = _sample_value(
            before_text,
            "kestrel_ingest_events_total",
            {"provider": "openai", "status": "duplicate"},
        )

        # Normalized route template check
        r_user = test_client.get(
            f"/api/v1/users/{unknown_user_uuid}",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert r_user.status_code == 404

        # Unmatched route must collapse to 'unmatched' instead of raw URL
        r_unmatched = test_client.get(unmatched_probe)
        assert r_unmatched.status_code == 404

        # Ingest counter (success + duplicate)
        idemp = f"idem-{uuid.uuid4().hex}"
        ingest_payload = {
            "idempotency_key": idemp,
            "occurred_at": datetime.now(UTC).isoformat(),
            "app_name": "metrics-app",
            "provider": "openai",
            "model": "gpt-4o-mini",
            "input_tokens": 12,
            "output_tokens": 8,
            "token_source": "measured",
            "latency_ms": 95,
            "status": "success",
        }
        r_ing1 = test_client.post(
            "/api/v1/ingest/events",
            headers={"X-API-Key": raw_api_key},
            json=ingest_payload,
        )
        assert r_ing1.status_code == 201
        r_ing2 = test_client.post(
            "/api/v1/ingest/events",
            headers={"X-API-Key": raw_api_key},
            json=ingest_payload,
        )
        assert r_ing2.status_code == 200

        record_provider_health_check(provider_type="ollama", status="healthy")
        record_alert_evaluation(result="fire")

        metrics_resp = test_client.get("/metrics")
        assert metrics_resp.status_code == 200
        assert metrics_resp.headers["content-type"].startswith("text/plain")
        assert metrics_resp.headers.get("cache-control") == "no-store"

        body = metrics_resp.text
        families = {f.name for f in text_string_to_metric_families(body)}
        assert "kestrel_http_requests" in families or "kestrel_http_requests_total" in body
        assert "kestrel_http_request_duration_seconds" in families
        assert "kestrel_ingest_events" in families or "kestrel_ingest_events_total" in body
        assert (
            "kestrel_provider_health_checks" in families
            or "kestrel_provider_health_checks_total" in body
        )
        assert "kestrel_alerts_evaluated" in families or "kestrel_alerts_evaluated_total" in body

        after_users_404 = _sample_value(
            body,
            "kestrel_http_requests_total",
            {"method": "GET", "path_template": "/api/v1/users/{user_id}", "status_code": "404"},
        )
        after_unmatched_404 = _sample_value(
            body,
            "kestrel_http_requests_total",
            {"method": "GET", "path_template": "unmatched", "status_code": "404"},
        )
        after_duration_count = _sample_value(
            body,
            "kestrel_http_request_duration_seconds_count",
            {"method": "GET", "path_template": "/api/v1/users/{user_id}"},
        )
        after_ingest_success = _sample_value(
            body,
            "kestrel_ingest_events_total",
            {"provider": "openai", "status": "success"},
        )
        after_ingest_dup = _sample_value(
            body,
            "kestrel_ingest_events_total",
            {"provider": "openai", "status": "duplicate"},
        )

        assert after_users_404 == before_users_404 + 1.0
        assert after_unmatched_404 == before_unmatched_404 + 1.0
        assert after_duration_count >= 1.0
        assert after_ingest_success == before_ingest_success + 1.0
        assert after_ingest_dup == before_ingest_dup + 1.0

        # Zero PII / secrets / raw UUIDs leaked in metrics exposition
        for forbidden in (
            user_email,
            str(admin.id),
            str(ws.id),
            raw_api_key,
            unknown_user_uuid,
            unmatched_probe,
        ):
            assert forbidden not in body


def _create_test_api_key(db: Session, admin: User) -> tuple[object, str]:
    generated = generate_api_key()
    # create_api_key generates & hashes its own key internally; use its tuple return
    del generated
    return create_api_key(db, actor_user=admin, name="metrics-ingest-key")


def test_metrics_optional_bearer_token_enforcement(db_session: Session) -> None:
    """Verify METRICS_AUTH_TOKEN protects /metrics when configured."""
    get_settings.cache_clear()
    reset_db_connections()
    metrics_token = f"metrics-tok-{secrets.token_urlsafe(16)}"

    try:
        with _make_metrics_client(db_session, metrics_auth_token=metrics_token) as test_client:
            missing = test_client.get("/metrics")
            assert missing.status_code == 401
            assert missing.headers.get("www-authenticate") == "Bearer"

            wrong = test_client.get("/metrics", headers={"Authorization": "Bearer wrong-token"})
            assert wrong.status_code == 403

            valid = test_client.get(
                "/metrics", headers={"Authorization": f"Bearer {metrics_token}"}
            )
            assert valid.status_code == 200
            assert "kestrel_http_requests_total" in valid.text
    finally:
        get_settings.cache_clear()
        reset_db_connections()


def test_monitoring_provisioning_dashboard_valid_json() -> None:
    """Verify Grafana operational dashboard JSON parses cleanly and queries core Kestrel metrics."""
    dashboard_path = (
        Path(__file__).resolve().parents[2]
        / "infra"
        / "monitoring"
        / "grafana"
        / "dashboards"
        / "kestrel-ops.json"
    )
    raw = dashboard_path.read_text(encoding="utf-8")
    parsed = json.loads(raw)
    assert parsed["uid"] == "kestrel-ops"
    assert len(parsed["panels"]) >= 4
    for expected_metric in (
        "kestrel_http_requests_total",
        "kestrel_http_request_duration_seconds_bucket",
        "kestrel_ingest_events_total",
        "kestrel_provider_health_checks_total",
    ):
        assert expected_metric in raw
