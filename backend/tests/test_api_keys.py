"""Tests for API key generation helpers, management endpoints, constraints, and log safety."""

import logging
import uuid
from collections.abc import Generator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.security import (
    API_KEY_DISPLAY_PREFIX_LEN,
    API_KEY_PREFIX,
    generate_api_key,
    hash_api_key,
)
from app.modules.audit.models import AuditLog
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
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


def _setup_workspace_user(
    db: Session,
    email: str = "ak_admin@example.com",
    role: str = Role.ADMIN.value,
) -> tuple[Workspace, User, str]:
    """Helper to create a committed workspace, user, and bearer token."""
    ws = Workspace(name="Key Org", slug=f"key-org-{uuid.uuid4().hex[:6]}")
    db.add(ws)
    db.flush()

    user = User(
        workspace_id=ws.id,
        email=email.lower(),
        password_hash=hash_password("KeyPass123456!"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()

    token, _ = create_access_token(user.id)
    return ws, user, token


# -----------------------------------------------------------------------------
# Helper unit tests
# -----------------------------------------------------------------------------


def test_generate_api_key_format_uniqueness_and_hash() -> None:
    """Verify key generation produces unique kst_ keys, 12-char prefix, and SHA-256 hash."""
    k1, p1, h1 = generate_api_key()
    k2, p2, h2 = generate_api_key()

    assert k1 != k2
    assert h1 != h2
    assert k1.startswith(API_KEY_PREFIX)
    assert len(p1) == API_KEY_DISPLAY_PREFIX_LEN
    assert p1 == k1[:API_KEY_DISPLAY_PREFIX_LEN]
    assert len(h1) == 64
    assert hash_api_key(k1) == h1
    assert hash_api_key(k1) == hash_api_key(k1)


# -----------------------------------------------------------------------------
# API Key Management Endpoints
# -----------------------------------------------------------------------------


def test_create_api_key_returns_once_and_stores_only_hash(
    auth_client: TestClient, db_session: Session
) -> None:
    """Creating an API key returns raw key once with Cache-Control: no-store and stores hash."""
    ws, admin, token = _setup_workspace_user(db_session, "ak_create@example.com")

    resp = auth_client.post(
        "/api/v1/api-keys",
        json={"name": "  Production Ingest  "},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 201
    assert "no-store" in resp.headers.get("cache-control", "")

    data = resp.json()
    raw_key = data["key"]
    assert raw_key.startswith("kst_")
    assert data["key_prefix"] == raw_key[:12]
    assert data["name"] == "Production Ingest"

    # Raw key must appear in NO column of any api_key or audit_log row
    key_row = db_session.scalar(select(ApiKey).where(ApiKey.id == uuid.UUID(data["id"])))
    assert key_row is not None
    assert key_row.key_hash == hash_api_key(raw_key)
    assert key_row.key_prefix == raw_key[:12]
    assert raw_key not in str(key_row.__dict__)

    audit_row = db_session.scalar(
        select(AuditLog).where(
            AuditLog.workspace_id == ws.id,
            AuditLog.action == "api_key.create",
        )
    )
    assert audit_row is not None
    assert audit_row.target_type == "api_key"
    assert audit_row.target_id == str(key_row.id)
    assert audit_row.details == {"name": "Production Ingest", "key_prefix": raw_key[:12]}
    assert raw_key not in str(audit_row.__dict__)


def test_list_api_keys_excludes_secrets_and_isolates_workspaces(
    auth_client: TestClient, db_session: Session
) -> None:
    """Listing API keys returns newest-first scoped metadata without keys or hashes."""
    ws_a, _, token_a = _setup_workspace_user(db_session, "list_a@example.com")
    ws_b, _, token_b = _setup_workspace_user(db_session, "list_b@example.com")

    r1 = auth_client.post(
        "/api/v1/api-keys",
        json={"name": "Key Alpha 1"},
        headers={"Authorization": f"Bearer {token_a}"},
    )
    k1 = db_session.scalar(select(ApiKey).where(ApiKey.id == uuid.UUID(r1.json()["id"])))
    assert k1 is not None
    k1.created_at = k1.created_at - timedelta(minutes=1)
    db_session.commit()

    r2 = auth_client.post(
        "/api/v1/api-keys",
        json={"name": "Key Alpha 2"},
        headers={"Authorization": f"Bearer {token_a}"},
    )
    auth_client.post(
        "/api/v1/api-keys",
        json={"name": "Key Beta 1"},
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert r1.status_code == 201 and r2.status_code == 201

    list_a = auth_client.get(
        "/api/v1/api-keys",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert list_a.status_code == 200
    items_a = list_a.json()
    assert len(items_a) == 2
    assert [item["name"] for item in items_a] == ["Key Alpha 2", "Key Alpha 1"]
    for item in items_a:
        assert "key" not in item
        assert "key_hash" not in item
        assert set(item.keys()) == {
            "id",
            "name",
            "key_prefix",
            "created_at",
            "last_used_at",
            "revoked_at",
            "created_by_user_id",
        }


def test_api_keys_rbac_and_unauthenticated(auth_client: TestClient, db_session: Session) -> None:
    """Viewers receive 403 and unauthenticated callers receive 401 on API key routes."""
    _, _, viewer_tok = _setup_workspace_user(
        db_session, "ak_viewer@example.com", role=Role.VIEWER.value
    )
    fake_id = uuid.uuid4()

    # Unauthenticated -> 401
    assert auth_client.post("/api/v1/api-keys", json={"name": "k"}).status_code == 401
    assert auth_client.get("/api/v1/api-keys").status_code == 401
    assert auth_client.post(f"/api/v1/api-keys/{fake_id}/revoke").status_code == 401

    # Viewer -> 403
    headers = {"Authorization": f"Bearer {viewer_tok}"}
    assert (
        auth_client.post("/api/v1/api-keys", json={"name": "k"}, headers=headers).status_code == 403
    )
    assert auth_client.get("/api/v1/api-keys", headers=headers).status_code == 403
    assert (
        auth_client.post(f"/api/v1/api-keys/{fake_id}/revoke", headers=headers).status_code == 403
    )


def test_revoke_api_key_idempotent_and_cross_tenant_404(
    auth_client: TestClient, db_session: Session
) -> None:
    """Revoking is idempotent with a single audit log; foreign or unknown keys return 404."""
    ws_a, _, token_a = _setup_workspace_user(db_session, "rev_a@example.com")
    _, _, token_b = _setup_workspace_user(db_session, "rev_b@example.com")

    create_resp = auth_client.post(
        "/api/v1/api-keys",
        json={"name": "Temp Key"},
        headers={"Authorization": f"Bearer {token_a}"},
    )
    key_id = create_resp.json()["id"]

    # First revoke -> 204
    rev1 = auth_client.post(
        f"/api/v1/api-keys/{key_id}/revoke",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert rev1.status_code == 204

    # Second revoke (idempotent) -> 204, still 1 audit row
    rev2 = auth_client.post(
        f"/api/v1/api-keys/{key_id}/revoke",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert rev2.status_code == 204

    revoke_audits = db_session.scalars(
        select(AuditLog).where(
            AuditLog.workspace_id == ws_a.id,
            AuditLog.action == "api_key.revoke",
        )
    ).all()
    assert len(revoke_audits) == 1

    # Cross-tenant revoke -> 404
    cross = auth_client.post(
        f"/api/v1/api-keys/{key_id}/revoke",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert cross.status_code == 404
    assert cross.json() == {"detail": "API key not found"}

    # Unknown UUID -> 404
    unknown = auth_client.post(
        f"/api/v1/api-keys/{uuid.uuid4()}/revoke",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert unknown.status_code == 404


def test_api_key_active_limit_20_enforced_and_revoked_excluded(
    auth_client: TestClient, db_session: Session
) -> None:
    """At most 20 active keys allowed per workspace (21st -> 409); revoked keys free slots."""
    _, _, token = _setup_workspace_user(db_session, "limit_admin@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    created_ids = []
    for i in range(20):
        r = auth_client.post("/api/v1/api-keys", json={"name": f"Key-{i}"}, headers=headers)
        assert r.status_code == 201
        created_ids.append(r.json()["id"])

    # 21st active key fails with 409
    r21 = auth_client.post("/api/v1/api-keys", json={"name": "Key-20"}, headers=headers)
    assert r21.status_code == 409
    assert r21.json() == {"detail": "API key limit reached"}

    # Revoke one key -> slot freed
    rev = auth_client.post(f"/api/v1/api-keys/{created_ids[0]}/revoke", headers=headers)
    assert rev.status_code == 204

    r_after = auth_client.post(
        "/api/v1/api-keys", json={"name": "Key-Replacement"}, headers=headers
    )
    assert r_after.status_code == 201


def test_api_key_db_constraints_and_foreign_keys(db_session: Session) -> None:
    """Verify unique key_hash, RESTRICT workspace delete, and SET NULL on user delete."""
    ws, user, _ = _setup_workspace_user(db_session, "fk_ak@example.com")
    _, prefix1, h = generate_api_key()
    _, prefix2, _ = generate_api_key()

    k1 = ApiKey(
        workspace_id=ws.id,
        name="Constraint Key 1",
        key_prefix=prefix1,
        key_hash=h,
        created_by_user_id=user.id,
    )
    db_session.add(k1)
    db_session.flush()

    # Duplicate key_hash -> IntegrityError
    k2 = ApiKey(
        workspace_id=ws.id,
        name="Constraint Key 2",
        key_prefix=prefix2,
        key_hash=h,
        created_by_user_id=user.id,
    )
    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.add(k2)
            db_session.flush()

    # Delete creating user -> created_by_user_id becomes NULL (SET NULL)
    db_session.delete(user)
    db_session.flush()
    db_session.refresh(k1)
    assert k1.created_by_user_id is None

    # Delete workspace while api_key child exists -> RESTRICT IntegrityError
    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.delete(ws)
            db_session.flush()


def test_api_keys_log_safety_never_leaks_secret(
    auth_client: TestClient,
    db_session: Session,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Create, ingest, and rejected-key logs never emit raw API keys."""
    _, _, token = _setup_workspace_user(db_session, "ak_logsafe@example.com")
    caplog.set_level(logging.DEBUG)

    create_resp = auth_client.post(
        "/api/v1/api-keys",
        json={"name": "Safe Key"},
        headers={"Authorization": f"Bearer {token}"},
    )
    raw_key = create_resp.json()["key"]

    # Valid ingest
    auth_client.post(
        "/api/v1/ingest/events",
        json={
            "occurred_at": "2026-12-03T12:00:00Z",
            "app_name": "rag-bot",
            "provider": "openai",
            "model": "gpt-4o",
            "input_tokens": 10,
            "output_tokens": 5,
            "token_source": "measured",
            "latency_ms": 100,
            "status": "success",
        },
        headers={"X-API-Key": raw_key},
    )

    # Rejected unknown key
    fake_secret_key = "kst_fake_secret_never_log_me_xyz123456"
    auth_client.post(
        "/api/v1/ingest/events",
        json={},
        headers={"X-API-Key": fake_secret_key},
    )

    all_logs = caplog.text
    assert raw_key not in all_logs
    assert fake_secret_key not in all_logs
