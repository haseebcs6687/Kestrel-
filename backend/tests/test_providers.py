"""Tests for provider Fernet crypto, health adapters, RBAC, tenant isolation, and worker."""

import json
import uuid
from collections.abc import Generator
from contextlib import contextmanager

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.audit.models import AuditLog
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.providers.adapters import probe_provider
from app.modules.providers.crypto import (
    ProviderCredentialsKeyError,
    decrypt_api_key,
    encrypt_api_key,
)
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck
from app.modules.providers.router import get_provider_http_client
from app.modules.workspaces.models import Workspace
from app.worker import create_scheduler, run_health_check_cycle


def _create_ws_user(
    db: Session,
    *,
    email: str,
    role: str = Role.ADMIN.value,
) -> tuple[Workspace, User, str]:
    ws = Workspace(name="Provider WS", slug=f"prov-ws-{uuid.uuid4().hex[:6]}")
    db.add(ws)
    db.flush()
    user = User(
        workspace_id=ws.id,
        email=email.lower(),
        password_hash=hash_password("ProviderPass123!"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    tok, _ = create_access_token(user.id)
    return ws, user, tok


@pytest.fixture
def test_fernet_key() -> str:
    """Return an ephemeral test-only Fernet key generated at runtime."""
    return Fernet.generate_key().decode("ascii")


def _make_provider_client(
    db_session: Session,
    *,
    credentials_key: str | None,
    mock_http_client: httpx.Client | None = None,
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
        provider_credentials_key=SecretStr(credentials_key) if credentials_key else None,
        health_check_timeout_seconds=2.0,
    )
    app = create_app(override_settings)
    app.dependency_overrides[get_settings] = lambda: override_settings
    app.dependency_overrides[get_db] = lambda: db_session
    if mock_http_client is not None:
        app.dependency_overrides[get_provider_http_client] = lambda: mock_http_client
    return TestClient(app)


@pytest.fixture
def provider_client(
    db_session: Session,
    test_fernet_key: str,
) -> Generator[TestClient]:
    """TestClient configured with an ephemeral test-only PROVIDER_CREDENTIALS_KEY."""
    get_settings.cache_clear()
    reset_db_connections()
    with _make_provider_client(db_session, credentials_key=test_fernet_key) as test_client:
        yield test_client
    get_settings.cache_clear()
    reset_db_connections()


def test_fernet_encrypt_decrypt_roundtrip_and_fail_closed(test_fernet_key: str) -> None:
    """Verify Fernet encryption roundtrip and fail-closed behavior on missing/wrong keys."""
    plaintext = "provider-credential-alpha-99887766"
    ciphertext = encrypt_api_key(plaintext, test_fernet_key)
    assert isinstance(ciphertext, bytes)
    assert plaintext.encode("utf-8") not in ciphertext
    assert decrypt_api_key(ciphertext, test_fernet_key) == plaintext

    # Missing key fails closed
    with pytest.raises(ProviderCredentialsKeyError, match="not configured"):
        encrypt_api_key(plaintext, None)
    with pytest.raises(ProviderCredentialsKeyError, match="not configured"):
        decrypt_api_key(ciphertext, "")

    # Invalid or wrong key fails closed
    with pytest.raises(ProviderCredentialsKeyError, match="invalid"):
        encrypt_api_key(plaintext, "not-a-valid-fernet-key")
    other_key = Fernet.generate_key().decode("ascii")
    with pytest.raises(ProviderCredentialsKeyError, match="cannot be decrypted"):
        decrypt_api_key(ciphertext, other_key)


def test_probe_adapters_with_mock_transport() -> None:
    """Verify openai_compatible, gemini, and ollama adapters classify responses safely."""
    observed_requests: list[tuple[str, dict[str, str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        observed_requests.append((str(request.url), dict(request.headers)))
        url = str(request.url)
        if url == "https://api.example.com/v1/models":
            assert request.headers.get("authorization") == "Bearer openai-cred-sample"
            return httpx.Response(200, json={"data": []})
        if url == "https://generativelanguage.googleapis.com/v1beta/models":
            assert request.headers.get("x-goog-api-key") == "gemini-cred-sample"
            assert "gemini-cred-sample" not in url
            return httpx.Response(429, json={"error": "quota"})
        if url == "http://127.0.0.1:11434/api/tags":
            return httpx.Response(200, json={"models": [{"name": "llama3.2:latest"}]})
        if url == "http://127.0.0.1:11435/api/tags":
            return httpx.Response(401, text="denied")
        if url == "http://127.0.0.1:11436/api/tags":
            raise httpx.ReadTimeout("timed out")
        raise httpx.ConnectError("refused")

    client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        res_openai = probe_provider(
            provider_type="openai_compatible",
            base_url="https://api.example.com/v1",
            default_model="gpt-4o-mini",
            api_key="openai-cred-sample",
            http_client=client,
        )
        assert res_openai.status == "healthy"
        assert res_openai.error_type is None
        assert res_openai.latency_ms is not None and res_openai.latency_ms >= 0

        res_gemini = probe_provider(
            provider_type="gemini",
            base_url=None,
            default_model="gemini-2.5-flash",
            api_key="gemini-cred-sample",
            http_client=client,
        )
        assert res_gemini.status == "degraded"
        assert res_gemini.error_type == "rate_limited"

        res_ollama_ok = probe_provider(
            provider_type="ollama",
            base_url="http://127.0.0.1:11434",
            default_model="llama3.2",
            api_key=None,
            http_client=client,
        )
        assert res_ollama_ok.status == "healthy"

        res_ollama_missing = probe_provider(
            provider_type="ollama",
            base_url="http://127.0.0.1:11434",
            default_model="qwen2.5",
            api_key=None,
            http_client=client,
        )
        assert res_ollama_missing.status == "degraded"
        assert res_ollama_missing.error_type == "model_not_found"

        res_unauth = probe_provider(
            provider_type="ollama",
            base_url="http://127.0.0.1:11435",
            default_model=None,
            api_key=None,
            http_client=client,
        )
        assert res_unauth.status == "unhealthy"
        assert res_unauth.error_type == "authentication_error"

        res_timeout = probe_provider(
            provider_type="ollama",
            base_url="http://127.0.0.1:11436",
            default_model=None,
            api_key=None,
            http_client=client,
        )
        assert res_timeout.status == "unhealthy"
        assert res_timeout.error_type == "timeout"

        res_conn = probe_provider(
            provider_type="ollama",
            base_url="http://127.0.0.1:11437",
            default_model=None,
            api_key=None,
            http_client=client,
        )
        assert res_conn.status == "unhealthy"
        assert res_conn.error_type == "connection_error"
    finally:
        client.close()


def test_provider_crud_rbac_secret_non_leakage_and_tenant_isolation(
    provider_client: TestClient,
    db_session: Session,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Verify full API lifecycle, RBAC, 404 isolation, rotation/clearing, and zero secret leaks."""
    ws_a, _admin_a, tok_admin_a = _create_ws_user(
        db_session, email="prov-admin-a@example.com", role=Role.ADMIN.value
    )
    viewer_a = User(
        workspace_id=ws_a.id,
        email="prov-viewer-a@example.com",
        password_hash=hash_password("ProviderPass123!"),
        role=Role.VIEWER.value,
        is_active=True,
    )
    db_session.add(viewer_a)
    db_session.commit()
    tok_viewer_a, _ = create_access_token(viewer_a.id)

    _ws_b, _admin_b, tok_admin_b = _create_ws_user(
        db_session, email="prov-admin-b@example.com", role=Role.ADMIN.value
    )

    h_admin_a = {"Authorization": f"Bearer {tok_admin_a}"}
    h_viewer_a = {"Authorization": f"Bearer {tok_viewer_a}"}
    h_admin_b = {"Authorization": f"Bearer {tok_admin_b}"}

    # Unauthenticated rejected
    assert provider_client.get("/api/v1/providers").status_code == 401

    # Invalid URL (userinfo / scheme) rejected
    bad_url_resp = provider_client.post(
        "/api/v1/providers",
        headers=h_admin_a,
        json={
            "name": "Bad URL",
            "provider_type": "openai_compatible",
            "base_url": "https://user:pass@example.com/v1",
        },
    )
    assert bad_url_resp.status_code == 422

    # Admin creates encrypted provider connection
    secret_alpha = "kestrel-dummy-upstream-secret-alpha-001"
    create_resp = provider_client.post(
        "/api/v1/providers",
        headers=h_admin_a,
        json={
            "name": "Groq Primary",
            "provider_type": "openai_compatible",
            "base_url": "https://api.groq.com/openai/v1",
            "default_model": "llama-3.3-70b-versatile",
            "api_key": secret_alpha,
            "is_enabled": True,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    conn_id = created["id"]
    assert created["has_api_key"] is True
    assert created["latest_status"] == "unchecked"
    assert "encrypted_api_key" not in created
    assert "api_key" not in created
    assert secret_alpha not in create_resp.text

    # Duplicate name -> 409
    dup_resp = provider_client.post(
        "/api/v1/providers",
        headers=h_admin_a,
        json={
            "name": "Groq Primary",
            "provider_type": "ollama",
            "base_url": "http://127.0.0.1:11434",
        },
    )
    assert dup_resp.status_code == 409

    # Viewer can read list and history, forbidden on mutations
    list_viewer = provider_client.get("/api/v1/providers", headers=h_viewer_a)
    assert list_viewer.status_code == 200
    assert len(list_viewer.json()) == 1
    assert secret_alpha not in list_viewer.text

    assert (
        provider_client.post(
            "/api/v1/providers",
            headers=h_viewer_a,
            json={"name": "Nope", "provider_type": "ollama"},
        ).status_code
        == 403
    )
    assert (
        provider_client.patch(
            f"/api/v1/providers/{conn_id}",
            headers=h_viewer_a,
            json={"is_enabled": False},
        ).status_code
        == 403
    )
    assert (
        provider_client.delete(
            f"/api/v1/providers/{conn_id}",
            headers=h_viewer_a,
        ).status_code
        == 403
    )
    assert (
        provider_client.post(
            f"/api/v1/providers/{conn_id}/check",
            headers=h_viewer_a,
        ).status_code
        == 403
    )

    # Cross-tenant isolation -> 404 everywhere
    assert provider_client.get("/api/v1/providers", headers=h_admin_b).json() == []
    assert (
        provider_client.patch(
            f"/api/v1/providers/{conn_id}", headers=h_admin_b, json={"is_enabled": False}
        ).status_code
        == 404
    )
    assert (
        provider_client.delete(f"/api/v1/providers/{conn_id}", headers=h_admin_b).status_code == 404
    )
    assert (
        provider_client.post(f"/api/v1/providers/{conn_id}/check", headers=h_admin_b).status_code
        == 404
    )
    assert (
        provider_client.get(f"/api/v1/providers/{conn_id}/health", headers=h_admin_b).status_code
        == 404
    )

    # Rotate key + toggle enabled, then clear key
    secret_beta = "kestrel-dummy-upstream-secret-beta-002"
    rot_resp = provider_client.patch(
        f"/api/v1/providers/{conn_id}",
        headers=h_admin_a,
        json={"api_key": secret_beta, "is_enabled": False},
    )
    assert rot_resp.status_code == 200
    assert rot_resp.json()["has_api_key"] is True
    assert rot_resp.json()["is_enabled"] is False
    assert secret_beta not in rot_resp.text

    clear_resp = provider_client.patch(
        f"/api/v1/providers/{conn_id}",
        headers=h_admin_a,
        json={"clear_api_key": True, "is_enabled": True},
    )
    assert clear_resp.status_code == 200
    assert clear_resp.json()["has_api_key"] is False
    assert clear_resp.json()["is_enabled"] is True

    # Audit logs never contain secret strings or forbidden keys
    audits = db_session.scalars(select(AuditLog).where(AuditLog.workspace_id == ws_a.id)).all()
    assert len(audits) >= 3
    audit_blob = json.dumps([{"action": a.action, "details": a.details} for a in audits])
    assert secret_alpha not in audit_blob
    assert secret_beta not in audit_blob
    assert secret_alpha not in caplog.text
    assert secret_beta not in caplog.text

    # Delete cascades cleanest
    assert (
        provider_client.delete(f"/api/v1/providers/{conn_id}", headers=h_admin_a).status_code == 204
    )
    assert provider_client.get("/api/v1/providers", headers=h_admin_a).json() == []


def test_provider_manual_check_persistence_and_missing_key_fail_closed(
    db_session: Session,
    test_fernet_key: str,
) -> None:
    """Verify manual check persists health rows and missing Fernet key fails closed (503)."""
    _ws, _admin, tok_admin = _create_ws_user(
        db_session, email="prov-check-admin@example.com", role=Role.ADMIN.value
    )
    headers = {"Authorization": f"Bearer {tok_admin}"}

    # 1. Without PROVIDER_CREDENTIALS_KEY, storing a key fails closed (503); Ollama works
    with _make_provider_client(db_session, credentials_key=None) as no_key_client:
        fail_create = no_key_client.post(
            "/api/v1/providers",
            headers=headers,
            json={
                "name": "Fail Closed OpenAI",
                "provider_type": "openai_compatible",
                "base_url": "https://api.example.com/v1",
                "api_key": "kestrel-dummy-secret-failclosed",
            },
        )
        assert fail_create.status_code == 503

        ollama_ok = no_key_client.post(
            "/api/v1/providers",
            headers=headers,
            json={
                "name": "Local Ollama",
                "provider_type": "ollama",
                "base_url": "http://127.0.0.1:11434",
            },
        )
        assert ollama_ok.status_code == 201
        assert ollama_ok.json()["has_api_key"] is False

    # 2. With valid Fernet key + mock transport, check persists health check row and updates summary
    def transport_handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("x-goog-api-key") == "kestrel-dummy-gemini-check"
        return httpx.Response(200, json={"models": []})

    mock_http = httpx.Client(transport=httpx.MockTransport(transport_handler))
    try:
        with _make_provider_client(
            db_session,
            credentials_key=test_fernet_key,
            mock_http_client=mock_http,
        ) as check_client:
            created = check_client.post(
                "/api/v1/providers",
                headers=headers,
                json={
                    "name": "Gemini Cloud",
                    "provider_type": "gemini",
                    "default_model": "gemini-2.5-flash",
                    "api_key": "kestrel-dummy-gemini-check",
                },
            )
            assert created.status_code == 201
            conn_id = created.json()["id"]

            check_resp = check_client.post(f"/api/v1/providers/{conn_id}/check", headers=headers)
            assert check_resp.status_code == 200
            check_body = check_resp.json()
            assert check_body["status"] == "healthy"
            assert check_body["latency_ms"] >= 0
            assert check_body["error_type"] is None

            history = check_client.get(f"/api/v1/providers/{conn_id}/health", headers=headers)
            assert history.status_code == 200
            assert len(history.json()) == 1

            listed = check_client.get("/api/v1/providers", headers=headers)
            assert listed.status_code == 200
            gemini_row = next(r for r in listed.json() if r["id"] == conn_id)
            assert gemini_row["latest_status"] == "healthy"
            assert gemini_row["last_checked_at"] is not None
    finally:
        mock_http.close()


def test_worker_health_check_cycle_and_scheduler(
    db_session: Session,
    test_fernet_key: str,
) -> None:
    """Verify decoupled APScheduler worker probes enabled connections and isolates key errors."""
    ws, admin, _tok = _create_ws_user(
        db_session, email="prov-worker@example.com", role=Role.ADMIN.value
    )
    enabled_conn = ProviderConnection(
        workspace_id=ws.id,
        name="Worker Enabled Ollama",
        provider_type="ollama",
        base_url="http://127.0.0.1:11434",
        default_model="llama3.2",
        is_enabled=True,
        created_by_user_id=admin.id,
    )
    disabled_conn = ProviderConnection(
        workspace_id=ws.id,
        name="Worker Disabled Ollama",
        provider_type="ollama",
        base_url="http://127.0.0.1:11434",
        is_enabled=False,
        created_by_user_id=admin.id,
    )
    bad_key_conn = ProviderConnection(
        workspace_id=ws.id,
        name="Worker Mismatched Key OpenAI",
        provider_type="openai_compatible",
        base_url="https://api.example.com/v1",
        encrypted_api_key=encrypt_api_key(
            "kestrel-dummy-wrong-key-secret", Fernet.generate_key().decode("ascii")
        ),
        is_enabled=True,
        created_by_user_id=admin.id,
    )
    db_session.add_all([enabled_conn, disabled_conn, bad_key_conn])
    db_session.commit()

    @contextmanager
    def _session_ctx() -> Generator[Session]:
        yield db_session

    base = get_settings()
    worker_settings = Settings(
        app_env=base.app_env,
        postgres_user=base.postgres_user,
        postgres_password=base.postgres_password,
        postgres_db=base.postgres_db,
        postgres_host=base.postgres_host,
        postgres_port=base.postgres_port,
        jwt_secret_key=base.jwt_secret_key,
        provider_credentials_key=SecretStr(test_fernet_key),
        health_check_interval_seconds=30,
        health_check_timeout_seconds=2.0,
    )

    mock_http = httpx.Client(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, json={"models": [{"name": "llama3.2:latest"}]})
        )
    )
    try:
        checked = run_health_check_cycle(
            session_factory=_session_ctx,  # type: ignore[arg-type]
            settings=worker_settings,
            http_client=mock_http,
        )
    finally:
        mock_http.close()

    # Only enabled connections ran in this test's workspace (plus any other enabled rows if present)
    assert checked >= 2
    enabled_checks = db_session.scalars(
        select(ProviderHealthCheck).where(
            ProviderHealthCheck.provider_connection_id == enabled_conn.id
        )
    ).all()
    assert len(enabled_checks) == 1
    assert enabled_checks[0].status == "healthy"

    disabled_checks = db_session.scalars(
        select(ProviderHealthCheck).where(
            ProviderHealthCheck.provider_connection_id == disabled_conn.id
        )
    ).all()
    assert disabled_checks == []

    bad_key_checks = db_session.scalars(
        select(ProviderHealthCheck).where(
            ProviderHealthCheck.provider_connection_id == bad_key_conn.id
        )
    ).all()
    assert len(bad_key_checks) == 1
    assert bad_key_checks[0].status == "unhealthy"
    assert bad_key_checks[0].error_type == "credentials_key_error"

    scheduler = create_scheduler(settings=worker_settings, session_factory=_session_ctx)  # type: ignore[arg-type]
    jobs = scheduler.get_jobs()
    assert len(jobs) == 1
    assert jobs[0].id == "provider_health_check_cycle"
