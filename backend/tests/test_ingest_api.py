"""Tests for telemetry ingestion auth, validation, idempotency, DB constraints, and usage feed."""

import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.security import generate_api_key
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace


@pytest.fixture
def auth_client(db_session: Session) -> Generator[TestClient]:
    """Provide a TestClient bound to the transactional db_session fixture."""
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


def _create_workspace_and_key(
    db: Session,
    email: str = "ingest_admin@example.com",
    role: str = Role.ADMIN.value,
) -> tuple[Workspace, User, str, ApiKey, str]:
    """Create a committed workspace, user, JWT, and active API key."""
    ws = Workspace(name="Ingest WS", slug=f"ingest-ws-{uuid.uuid4().hex[:6]}")
    db.add(ws)
    db.flush()

    user = User(
        workspace_id=ws.id,
        email=email.lower(),
        password_hash=hash_password("IngestPass12345!"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.flush()

    full_key, prefix, key_hash = generate_api_key()
    api_key = ApiKey(
        workspace_id=ws.id,
        name="Ingest Key",
        key_prefix=prefix,
        key_hash=key_hash,
        created_by_user_id=user.id,
    )
    db.add(api_key)
    db.commit()

    jwt_tok, _ = create_access_token(user.id)
    return ws, user, jwt_tok, api_key, full_key


def _valid_payload(**overrides: object) -> dict[str, object]:
    """Build a valid ingest event payload with optional overrides."""
    base: dict[str, object] = {
        "occurred_at": datetime.now(UTC).isoformat(),
        "app_name": "rag-service",
        "provider": "openai",
        "model": "gpt-4o-mini",
        "input_tokens": 120,
        "output_tokens": 80,
        "total_tokens": 200,
        "token_source": "measured",
        "latency_ms": 345,
        "status": "success",
    }
    base.update(overrides)
    return base


# -----------------------------------------------------------------------------
# Ingest Auth & Boundary Isolation
# -----------------------------------------------------------------------------


def test_ingest_auth_all_failure_modes_identical_401(
    auth_client: TestClient, db_session: Session
) -> None:
    """All invalid API key presentations return identical 401 status, header, and body."""
    ws, user, jwt_tok, api_key, full_key = _create_workspace_and_key(
        db_session, "auth_modes@example.com"
    )
    revoked_full, rev_prefix, rev_hash = generate_api_key()
    revoked_row = ApiKey(
        workspace_id=ws.id,
        name="Revoked",
        key_prefix=rev_prefix,
        key_hash=rev_hash,
        revoked_at=datetime.now(UTC),
    )
    db_session.add(revoked_row)
    db_session.commit()

    payload = _valid_payload()
    cases: list[dict[str, str]] = [
        {},  # missing header
        {"X-API-Key": "completely_invalid_garbage"},  # no prefix
        {"X-API-Key": jwt_tok},  # JWT placed in X-API-Key
        {"X-API-Key": "kst_" + ("a" * 130)},  # over-long > 128 chars
        {"X-API-Key": "kst_unknown_key_value_123456789012"},  # valid shape, unknown
        {"X-API-Key": revoked_full},  # revoked key
    ]

    for headers in cases:
        resp = auth_client.post("/api/v1/ingest/events", json=payload, headers=headers)
        assert resp.status_code == 401
        assert resp.json() == {"detail": "Invalid API key"}
        assert resp.headers.get("www-authenticate") == "ApiKey"

    # Also verify Authorization Bearer JWT alone on ingest returns 401
    jwt_resp = auth_client.post(
        "/api/v1/ingest/events",
        json=payload,
        headers={"Authorization": f"Bearer {jwt_tok}"},
    )
    assert jwt_resp.status_code == 401
    assert jwt_resp.json() == {"detail": "Invalid API key"}


def test_api_key_rejected_on_jwt_endpoints(auth_client: TestClient, db_session: Session) -> None:
    """API keys cannot authenticate JWT endpoints (/auth/me, /usage/events, /api-keys)."""
    _, _, _, _, full_key = _create_workspace_and_key(db_session, "no_jwt_leak@example.com")

    for hdrs in [
        {"X-API-Key": full_key},
        {"Authorization": f"Bearer {full_key}"},
    ]:
        assert auth_client.get("/api/v1/auth/me", headers=hdrs).status_code == 401
        assert auth_client.get("/api/v1/usage/events", headers=hdrs).status_code == 401
        assert auth_client.get("/api/v1/api-keys", headers=hdrs).status_code == 401


def test_last_used_at_set_and_throttled_within_one_minute(
    auth_client: TestClient, db_session: Session
) -> None:
    """last_used_at is set on first call and unchanged by a second call within 1 minute."""
    _, _, _, api_key, full_key = _create_workspace_and_key(db_session, "throttle@example.com")
    assert api_key.last_used_at is None

    # First ingest
    r1 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(),
        headers={"X-API-Key": full_key},
    )
    assert r1.status_code == 201
    db_session.refresh(api_key)
    first_used = api_key.last_used_at
    assert first_used is not None

    # Second ingest inside the same minute (no update)
    r2 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(),
        headers={"X-API-Key": full_key},
    )
    assert r2.status_code == 201
    db_session.refresh(api_key)
    assert api_key.last_used_at == first_used

    # Backdate last_used_at > 1 minute ago -> third ingest updates it
    stale_time = first_used - timedelta(minutes=2)
    api_key.last_used_at = stale_time
    db_session.commit()
    r3 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(),
        headers={"X-API-Key": full_key},
    )
    assert r3.status_code == 201
    db_session.refresh(api_key)
    assert api_key.last_used_at == first_used
    assert api_key.last_used_at > stale_time


# -----------------------------------------------------------------------------
# Ingest Validation & Storage
# -----------------------------------------------------------------------------


def test_ingest_valid_event_computed_fields_and_null_costs(
    auth_client: TestClient, db_session: Session
) -> None:
    """Valid event computes total_tokens, preserves source, and leaves pricing NULL/'none'."""
    ws, _, _, _, full_key = _create_workspace_and_key(db_session, "valid_ingest@example.com")

    payload = _valid_payload(
        app_name="  chat-api  ",
        model="  gpt-4o  ",
        total_tokens=None,
        input_tokens=300,
        output_tokens=150,
        token_source="estimated",
        status="error",
        error_type="RateLimitError",
    )
    del payload["total_tokens"]  # test omitted total_tokens

    resp = auth_client.post(
        "/api/v1/ingest/events",
        json=payload,
        headers={"X-API-Key": full_key},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "created"
    event_id = body["id"]

    row = db_session.scalar(select(UsageEvent).where(UsageEvent.id == event_id))
    assert row is not None
    assert row.workspace_id == ws.id
    assert row.app_name == "chat-api"
    assert row.model == "gpt-4o"
    assert row.input_tokens == 300
    assert row.output_tokens == 150
    assert row.total_tokens == 450
    assert row.token_source == "estimated"
    assert row.status == "error"
    assert row.error_type == "RateLimitError"
    assert row.input_price_per_1m_usd is None
    assert row.output_price_per_1m_usd is None
    assert row.estimated_cost_usd is None
    assert row.cost_basis == "none"
    assert row.received_at is not None


@pytest.mark.parametrize(
    "bad_overrides",
    [
        {"total_tokens": 999},  # mismatch with 120 + 80
        {"input_tokens": -1},
        {"output_tokens": -1},
        {"occurred_at": "2026-12-03T12:00:00"},  # naive datetime
        {"occurred_at": (datetime.now(UTC) + timedelta(minutes=6)).isoformat()},  # >5m future
        {"occurred_at": (datetime.now(UTC) - timedelta(days=31)).isoformat()},  # >30d old
        {"status": "success", "error_type": "TimeoutError"},  # error_type on success
        {"status": "error", "error_type": "timeout with spaces"},  # free text error
        {"status": "error", "error_type": "E" * 65},  # oversized error_type
        {"provider": "OpenAI"},  # uppercase invalid
        {"provider": ".openai"},  # invalid pattern
        {"token_source": "guessed"},  # invalid enum
        {"latency_ms": -1},
        {"latency_ms": 3_600_001},  # above max
        {"app_name": "   "},  # whitespace only
        {"app_name": "a" * 121},
        {"model": "m" * 129},
        {"model": "gpt\x004"},  # control character
        {"idempotency_key": "bad key with spaces"},
        {"idempotency_key": "k" * 129},
        {"prompt": "secret user prompt"},  # privacy guard extra field
        {"response": "secret completion"},
        {"messages": [{"role": "user", "content": "hi"}]},
        {"workspace_id": str(uuid.uuid4())},
    ],
)
def test_ingest_validation_rejects_with_422_and_stores_nothing(
    auth_client: TestClient,
    db_session: Session,
    bad_overrides: dict[str, object],
) -> None:
    """Invalid payloads and forbidden prompt/workspace_id fields return 422 and store 0 rows."""
    ws, _, _, _, full_key = _create_workspace_and_key(db_session, "bad_val@example.com")
    payload = _valid_payload(**bad_overrides)

    resp = auth_client.post(
        "/api/v1/ingest/events",
        json=payload,
        headers={"X-API-Key": full_key},
    )
    assert resp.status_code == 422

    rows = db_session.scalars(select(UsageEvent).where(UsageEvent.workspace_id == ws.id)).all()
    assert len(rows) == 0


# -----------------------------------------------------------------------------
# Idempotency
# -----------------------------------------------------------------------------


def test_ingest_idempotency_first_write_wins_and_cross_workspace(
    auth_client: TestClient, db_session: Session
) -> None:
    """Duplicate idempotency keys return 200 within workspace; independent across tenants."""
    ws_a, _, _, _, key_a = _create_workspace_and_key(db_session, "idem_a@example.com")
    ws_b, _, _, _, key_b = _create_workspace_and_key(db_session, "idem_b@example.com")

    # 1. First write in Workspace A
    r1 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(
            idempotency_key="req-001", input_tokens=10, output_tokens=5, total_tokens=15
        ),
        headers={"X-API-Key": key_a},
    )
    assert r1.status_code == 201
    assert r1.json()["status"] == "created"
    created_id = r1.json()["id"]

    # 2. Second write in Workspace A with same key but different token numbers -> ignored!
    r2 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(
            idempotency_key="req-001", input_tokens=99, output_tokens=1, total_tokens=100
        ),
        headers={"X-API-Key": key_a},
    )
    assert r2.status_code == 200
    assert r2.json() == {"status": "duplicate"}

    rows_a = db_session.scalars(select(UsageEvent).where(UsageEvent.workspace_id == ws_a.id)).all()
    assert len(rows_a) == 1
    assert rows_a[0].id == created_id
    assert rows_a[0].input_tokens == 10

    # 3. Same key in Workspace B -> independent 201!
    r3 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(idempotency_key="req-001"),
        headers={"X-API-Key": key_b},
    )
    assert r3.status_code == 201

    # 4. Events without idempotency_key create separate rows
    r4 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(),
        headers={"X-API-Key": key_a},
    )
    r5 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(),
        headers={"X-API-Key": key_a},
    )
    assert r4.status_code == 201 and r5.status_code == 201
    assert r4.json()["id"] != r5.json()["id"]


# -----------------------------------------------------------------------------
# Usage Feed
# -----------------------------------------------------------------------------


def test_usage_feed_rbac_isolation_filters_pagination_and_tie_order(
    auth_client: TestClient, db_session: Session
) -> None:
    """Usage feed enforces JWT auth, tenant isolation, filters, pagination, and tie-breaking."""
    ws_a, admin_a, tok_a, _, key_a = _create_workspace_and_key(db_session, "feed_a@example.com")
    viewer_a = User(
        workspace_id=ws_a.id,
        email="feed_viewer@example.com",
        password_hash=hash_password("Pass123456789!"),
        role=Role.VIEWER.value,
        is_active=True,
    )
    db_session.add(viewer_a)
    db_session.commit()
    viewer_tok, _ = create_access_token(viewer_a.id)

    ws_b, _, _, _, key_b = _create_workspace_and_key(db_session, "feed_b@example.com")

    t_older = datetime.now(UTC) - timedelta(hours=2)
    t_tie = datetime.now(UTC) - timedelta(minutes=5)

    # Create 3 events in WS A (two sharing identical occurred_at t_tie) and 1 in WS B
    auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(
            occurred_at=t_older.isoformat(),
            provider="anthropic",
            model="claude-3",
            app_name="app1",
            status="error",
            error_type="Timeout",
        ),
        headers={"X-API-Key": key_a},
    )
    e2 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(
            occurred_at=t_tie.isoformat(), provider="openai", model="gpt-4o", app_name="app2"
        ),
        headers={"X-API-Key": key_a},
    ).json()["id"]
    e3 = auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(
            occurred_at=t_tie.isoformat(), provider="openai", model="gpt-4o", app_name="app2"
        ),
        headers={"X-API-Key": key_a},
    ).json()["id"]
    auth_client.post(
        "/api/v1/ingest/events",
        json=_valid_payload(app_name="secret-beta-app"),
        headers={"X-API-Key": key_b},
    )

    # Unauthenticated -> 401
    assert auth_client.get("/api/v1/usage/events").status_code == 401

    # Viewer and Admin -> 200; ordering newest first with tie-break id DESC
    for jwt in [tok_a, viewer_tok]:
        resp = auth_client.get(
            "/api/v1/usage/events",
            headers={"Authorization": f"Bearer {jwt}"},
        )
        assert resp.status_code == 200
        items = resp.json()
        assert len(items) == 3
        assert items[0]["id"] == e3
        assert items[1]["id"] == e2
        assert all("workspace_id" not in item for item in items)
        assert all(item["app_name"] != "secret-beta-app" for item in items)

    # Filters
    f_status = auth_client.get(
        "/api/v1/usage/events?status=error",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).json()
    assert len(f_status) == 1 and f_status[0]["provider"] == "anthropic"

    f_prov = auth_client.get(
        "/api/v1/usage/events?provider=openai&model=gpt-4o&app_name=app2",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).json()
    assert len(f_prov) == 2

    # Pagination
    p1 = auth_client.get(
        "/api/v1/usage/events?limit=1&offset=0",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).json()
    p2 = auth_client.get(
        "/api/v1/usage/events?limit=1&offset=1",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).json()
    assert p1[0]["id"] == e3 and p2[0]["id"] == e2


# -----------------------------------------------------------------------------
# UsageEvent DB Constraints
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_fields",
    [
        {"input_tokens": -1},
        {"output_tokens": -1},
        {"total_tokens": -1},
        {"latency_ms": -1},
        {"token_source": "invalid_src"},
        {"status": "pending"},
        {"status": "success", "error_type": "NotAllowedOnSuccess"},
        {"cost_basis": "free"},
    ],
)
def test_usage_events_db_check_constraints(
    db_session: Session,
    bad_fields: dict[str, object],
) -> None:
    """Verify PostgreSQL CHECK constraints reject invalid UsageEvent rows."""
    ws, _, _, _, _ = _create_workspace_and_key(db_session, "chk_usage@example.com")
    params: dict[str, object] = {
        "workspace_id": ws.id,
        "occurred_at": datetime.now(UTC),
        "app_name": "app",
        "provider": "openai",
        "model": "gpt-4o",
        "input_tokens": 1,
        "output_tokens": 1,
        "total_tokens": 2,
        "token_source": "measured",
        "latency_ms": 10,
        "status": "success",
        "cost_basis": "none",
    }
    params.update(bad_fields)

    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.add(UsageEvent(**params))
            db_session.flush()


def test_usage_events_partial_unique_index_and_workspace_restrict(db_session: Session) -> None:
    """Verify partial unique index (non-null vs null) and RESTRICT on workspace delete."""
    ws, _, _, _, _ = _create_workspace_and_key(db_session, "idx_usage@example.com")
    now = datetime.now(UTC)

    base = {
        "workspace_id": ws.id,
        "occurred_at": now,
        "app_name": "app",
        "provider": "openai",
        "model": "gpt-4o",
        "input_tokens": 1,
        "output_tokens": 1,
        "total_tokens": 2,
        "token_source": "measured",
        "latency_ms": 10,
        "status": "success",
        "cost_basis": "none",
    }

    # Multiple NULL idempotency keys allowed
    db_session.add(UsageEvent(**base, idempotency_key=None))
    db_session.add(UsageEvent(**base, idempotency_key=None))
    db_session.flush()

    # Non-null idempotency key unique per workspace
    db_session.add(UsageEvent(**base, idempotency_key="dup-key"))
    db_session.flush()
    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.add(UsageEvent(**base, idempotency_key="dup-key"))
            db_session.flush()

    # RESTRICT on workspace delete when usage_events exist
    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.delete(ws)
            db_session.flush()
