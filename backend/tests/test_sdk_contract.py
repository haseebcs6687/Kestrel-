"""Contract tests verifying kestrel-client SDK against the real FastAPI backend and PostgreSQL."""

from __future__ import annotations

import uuid
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from kestrel_client import KestrelClient
from kestrel_client._validation import build_event_payload
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.usage.models import UsageEvent


@pytest.fixture
def contract_client(db_session: Session) -> Generator[TestClient]:
    """Provide a TestClient wired directly to the transactional db_session fixture."""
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


def _provision_workspace_and_api_key(client: TestClient) -> tuple[str, str, str]:
    """Register an admin, login, and create an API key via real HTTP endpoints."""
    email = f"sdk_contract_{uuid.uuid4().hex[:8]}@example.com"
    password = "ContractTestPassword123!"

    reg_resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "workspace_name": "SDK Contract Org"},
    )
    assert reg_resp.status_code == 201

    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert login_resp.status_code == 200
    jwt_token = login_resp.json()["access_token"]

    key_resp = client.post(
        "/api/v1/api-keys",
        json={"name": "contract-sdk-key"},
        headers={"Authorization": f"Bearer {jwt_token}"},
    )
    assert key_resp.status_code == 201
    key_data = key_resp.json()
    return jwt_token, key_data["id"], key_data["key"]


def test_sdk_contract_track_success_error_retry_and_revoked(
    contract_client: TestClient,
    db_session: Session,
) -> None:
    """Verify real end-to-end compatibility between kestrel-client SDK and FastAPI backend."""
    jwt_token, key_id, raw_api_key = _provision_workspace_and_api_key(contract_client)

    sdk = KestrelClient(
        api_key=raw_api_key,
        base_url=str(contract_client.base_url),
        app_name="contract-app",
        background=False,
        http_client=contract_client,
    )

    # 1. Success event via track() -> accepted (201)
    with sdk.track("openai", "gpt-4o-mini") as call:
        call.set_usage(120, 40, source="measured")

    # 2. Error event via track() -> exception propagates unchanged, error_type == class name
    with pytest.raises(KeyError, match="secret_internal_msg"):
        with sdk.track("groq", "llama-3.1-8b"):
            raise KeyError("secret_internal_msg")

    assert sdk.stats()["sent"] == 2

    # Verify usage feed exposes both events accurately
    feed_resp = contract_client.get(
        "/api/v1/usage/events",
        headers={"Authorization": f"Bearer {jwt_token}"},
    )
    assert feed_resp.status_code == 200
    events = feed_resp.json()
    assert len(events) == 2

    by_provider = {ev["provider"]: ev for ev in events}
    ok_ev = by_provider["openai"]
    assert ok_ev["status"] == "success"
    assert ok_ev["model"] == "gpt-4o-mini"
    assert ok_ev["input_tokens"] == 120
    assert ok_ev["output_tokens"] == 40
    assert ok_ev["total_tokens"] == 160
    assert ok_ev["token_source"] == "measured"
    assert ok_ev["error_type"] is None

    err_ev = by_provider["groq"]
    assert err_ev["status"] == "error"
    assert err_ev["model"] == "llama-3.1-8b"
    assert err_ev["error_type"] == "KeyError"
    assert "secret_internal_msg" not in str(err_ev)

    # 3. Full SDK payload accepted with HTTP 201; same idempotency_key sent twice -> single row
    retry_payload = build_event_payload(
        provider="anthropic",
        model="claude-3-5-sonnet",
        input_tokens=50,
        output_tokens=25,
        latency_ms=210,
        status="success",
        token_source="measured",
        app_name="contract-app",
    )
    assert retry_payload is not None
    direct_201 = contract_client.post(
        "/api/v1/ingest/events",
        json=retry_payload,
        headers={"X-API-Key": raw_api_key},
    )
    assert direct_201.status_code == 201
    assert direct_201.json()["status"] == "created"

    assert sdk._transport is not None
    sdk._transport._send_with_retries(retry_payload)
    assert sdk.stats()["sent"] == 3

    retry_rows = db_session.scalars(
        select(UsageEvent).where(UsageEvent.idempotency_key == retry_payload["idempotency_key"])
    ).all()
    assert len(retry_rows) == 1

    # 4. Revoke key -> SDK receives 401, stops sending, host application unaffected
    revoke_resp = contract_client.post(
        f"/api/v1/api-keys/{key_id}/revoke",
        headers={"Authorization": f"Bearer {jwt_token}"},
    )
    assert revoke_resp.status_code == 204

    with sdk.track("openai", "gpt-4o") as call:
        call.set_usage(10, 5)
    with sdk.track("openai", "gpt-4o") as call:
        call.set_usage(10, 5)

    assert sdk.stats()["failed"] == 2
    final_feed = contract_client.get(
        "/api/v1/usage/events",
        headers={"Authorization": f"Bearer {jwt_token}"},
    ).json()
    assert len(final_feed) == 3

    sdk.close()
