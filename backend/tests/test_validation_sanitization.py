"""Tests verifying HTTP 422 validation responses never echo submitted input or ctx."""

import uuid
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.api_keys.models import ApiKey
from app.modules.api_keys.security import generate_api_key
from app.modules.auth.models import Role, User
from app.modules.auth.security import hash_password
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


def test_422_ingest_prompt_marker_not_echoed_and_preserves_loc_msg(
    auth_client: TestClient, db_session: Session
) -> None:
    """Rejecting an ingest payload with prompt field returns 422 without echoing input."""
    ws = Workspace(name="Sanitize WS", slug=f"san-ws-{uuid.uuid4().hex[:6]}")
    db_session.add(ws)
    db_session.flush()
    user = User(
        workspace_id=ws.id,
        email="sanitize@example.com",
        password_hash=hash_password("ValidPassword123!"),
        role=Role.ADMIN.value,
        is_active=True,
    )
    db_session.add(user)
    db_session.flush()
    full_key, prefix, key_hash = generate_api_key()
    db_session.add(
        ApiKey(
            workspace_id=ws.id,
            name="Sanitize Key",
            key_prefix=prefix,
            key_hash=key_hash,
            created_by_user_id=user.id,
        )
    )
    db_session.commit()

    marker = "UNIQUE_PROMPT_MARKER_DO_NOT_ECHO_422"
    resp = auth_client.post(
        "/api/v1/ingest/events",
        json={
            "occurred_at": "2026-12-03T12:00:00Z",
            "app_name": "rag-app",
            "provider": "openai",
            "model": "gpt-4o-mini",
            "input_tokens": 10,
            "output_tokens": 5,
            "token_source": "measured",
            "latency_ms": 100,
            "status": "success",
            "prompt": marker,
        },
        headers={"X-API-Key": full_key},
    )
    assert resp.status_code == 422
    assert marker not in resp.text

    detail = resp.json()["detail"]
    assert isinstance(detail, list) and len(detail) >= 1
    first = detail[0]
    assert "loc" in first
    assert "msg" in first
    assert "type" in first
    assert "input" not in first
    assert "ctx" not in first
    assert "url" not in first


def test_422_register_short_password_marker_not_echoed(
    auth_client: TestClient,
) -> None:
    """Rejecting a short password on /auth/register returns 422 without echoing it."""
    short_pw_marker = "SHORT_PW_99"
    resp = auth_client.post(
        "/api/v1/auth/register",
        json={
            "email": "shortpw@example.com",
            "password": short_pw_marker,
            "workspace_name": "Test Org",
        },
    )
    assert resp.status_code == 422
    assert short_pw_marker not in resp.text

    detail = resp.json()["detail"]
    assert isinstance(detail, list) and len(detail) >= 1
    first = detail[0]
    assert "loc" in first
    assert "msg" in first
    assert "type" in first
    assert "input" not in first
    assert "ctx" not in first
    assert "url" not in first
