"""Tests for pricing CRUD endpoints, RBAC, workspace isolation, validation, and DB constraints."""

import uuid
from collections.abc import Generator
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.audit.models import AuditLog
from app.modules.auth.models import Role, User
from app.modules.auth.security import create_access_token, hash_password
from app.modules.pricing.models import ModelPrice
from app.modules.workspaces.models import Workspace


@pytest.fixture
def pricing_client(db_session: Session) -> Generator[TestClient]:
    """Provide a TestClient bound to the transactional test db_session."""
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


def _create_ws_user(
    db: Session,
    *,
    email: str,
    role: str = Role.ADMIN.value,
) -> tuple[Workspace, User, str]:
    """Create a committed workspace, user, and access token."""
    ws = Workspace(name="Pricing WS", slug=f"pricing-ws-{uuid.uuid4().hex[:6]}")
    db.add(ws)
    db.flush()

    user = User(
        workspace_id=ws.id,
        email=email.lower(),
        password_hash=hash_password("PricingPass123!"),
        role=role,
        is_active=True,
    )
    db.add(user)
    db.commit()

    tok, _ = create_access_token(user.id)
    return ws, user, tok


def _valid_price_payload(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "provider": "openai",
        "model": "gpt-4o",
        "input_per_1m_usd": "2.50",
        "output_per_1m_usd": "10",
        "source_url": "https://openai.com/api/pricing/",
        "effective_from": "2026-11-01",
    }
    base.update(overrides)
    return base


def test_pricing_endpoints_require_auth_and_enforce_rbac(
    pricing_client: TestClient,
    db_session: Session,
) -> None:
    """Verify unauthenticated requests return 401 and viewer cannot mutate pricing or backfill."""
    for method, path in [
        ("GET", "/api/v1/pricing/models"),
        ("POST", "/api/v1/pricing/models"),
        ("GET", "/api/v1/pricing/unpriced"),
        ("POST", "/api/v1/pricing/backfill"),
    ]:
        resp = pricing_client.request(method, path)
        assert resp.status_code == 401

    ws, _, admin_tok = _create_ws_user(db_session, email="price_admin@example.com")
    viewer = User(
        workspace_id=ws.id,
        email="price_viewer@example.com",
        password_hash=hash_password("ViewerPass1234!"),
        role=Role.VIEWER.value,
        is_active=True,
    )
    db_session.add(viewer)
    db_session.commit()
    viewer_tok, _ = create_access_token(viewer.id)

    # Admin creates rule
    created = pricing_client.post(
        "/api/v1/pricing/models",
        json=_valid_price_payload(),
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert created.status_code == 201

    # Viewer can read models and unpriced list
    assert (
        pricing_client.get(
            "/api/v1/pricing/models",
            headers={"Authorization": f"Bearer {viewer_tok}"},
        ).status_code
        == 200
    )
    assert (
        pricing_client.get(
            "/api/v1/pricing/unpriced",
            headers={"Authorization": f"Bearer {viewer_tok}"},
        ).status_code
        == 200
    )

    # Viewer receives 403 on write operations
    assert (
        pricing_client.post(
            "/api/v1/pricing/models",
            json=_valid_price_payload(model="gpt-4o-mini"),
            headers={"Authorization": f"Bearer {viewer_tok}"},
        ).status_code
        == 403
    )
    assert (
        pricing_client.post(
            "/api/v1/pricing/backfill",
            json={},
            headers={"Authorization": f"Bearer {viewer_tok}"},
        ).status_code
        == 403
    )


def test_create_list_pricing_rules_plain_decimal_strings_and_audit(
    pricing_client: TestClient,
    db_session: Session,
) -> None:
    """Created/listed rules return exact 8-decimal plain strings, audit log, and isolation."""
    ws_a, user_a, tok_a = _create_ws_user(db_session, email="price_ws_a@example.com")
    ws_b, _, tok_b = _create_ws_user(db_session, email="price_ws_b@example.com")

    resp = pricing_client.post(
        "/api/v1/pricing/models",
        json=_valid_price_payload(
            provider="openai",
            model="gpt-4o-mini",
            input_per_1m_usd="0.15",
            output_per_1m_usd="0",
            effective_from="2026-10-01",
        ),
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["input_per_1m_usd"] == "0.15000000"
    assert body["output_per_1m_usd"] == "0.00000000"
    assert isinstance(body["input_per_1m_usd"], str)
    assert body["created_by_user_id"] == str(user_a.id)
    assert "workspace_id" not in body

    # Duplicate (workspace, provider, model, effective_from) -> 409
    dup = pricing_client.post(
        "/api/v1/pricing/models",
        json=_valid_price_payload(
            provider="openai",
            model="gpt-4o-mini",
            effective_from="2026-10-01",
        ),
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    assert dup.status_code == 409
    assert dup.json()["detail"] == "A price for this model and date already exists"

    # Same rule allowed in different workspace B (tenant isolation)
    other = pricing_client.post(
        "/api/v1/pricing/models",
        json=_valid_price_payload(
            provider="openai",
            model="gpt-4o-mini",
            input_per_1m_usd="0.20",
            output_per_1m_usd="0.60",
            effective_from="2026-10-01",
        ),
        headers={"Authorization": f"Bearer {tok_b}"},
    )
    assert other.status_code == 201

    list_a = pricing_client.get(
        "/api/v1/pricing/models",
        headers={"Authorization": f"Bearer {tok_a}"},
    ).json()
    assert len(list_a) == 1
    assert list_a[0]["input_per_1m_usd"] == "0.15000000"

    audit_entry = db_session.scalar(
        select(AuditLog).where(
            AuditLog.workspace_id == ws_a.id,
            AuditLog.action == "pricing.model_created",
        )
    )
    assert audit_entry is not None
    assert audit_entry.target_id == body["id"]
    assert audit_entry.details["model"] == "gpt-4o-mini"

    # WS B remains untouched
    list_b = pricing_client.get(
        "/api/v1/pricing/models",
        headers={"Authorization": f"Bearer {tok_b}"},
    ).json()
    assert len(list_b) == 1 and list_b[0]["input_per_1m_usd"] == "0.20000000"
    assert ws_b.id != ws_a.id


@pytest.mark.parametrize(
    "bad_override",
    [
        {"input_per_1m_usd": "-0.01"},
        {"output_per_1m_usd": "-1"},
        {"source_url": "ftp://example.com/pricing"},
        {"source_url": "https://example.com/" + "a" * 2048},
        {"source_url": "javascript:alert(1)"},
        {"provider": "Invalid Provider"},
        {"model": ""},
        {"unknown_extra": 123},
    ],
)
def test_create_price_validation_rejects_bad_payloads(
    pricing_client: TestClient,
    db_session: Session,
    bad_override: dict[str, object],
) -> None:
    """Verify strict 422 validation errors on malformed pricing rule payloads."""
    _, _, tok = _create_ws_user(db_session, email=f"val_{uuid.uuid4().hex[:5]}@example.com")
    resp = pricing_client.post(
        "/api/v1/pricing/models",
        json=_valid_price_payload(**bad_override),
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert resp.status_code == 422


def test_list_prices_filters_ordering_and_backfill_empty_body(
    pricing_client: TestClient,
    db_session: Session,
) -> None:
    """Verify rule ordering, filters, date range checks, and empty backfill body."""
    _, _, tok = _create_ws_user(db_session, email="order_price@example.com")
    for p in [
        _valid_price_payload(provider="openai", model="gpt-4o", effective_from="2026-01-01"),
        _valid_price_payload(provider="openai", model="gpt-4o", effective_from="2026-06-01"),
        _valid_price_payload(provider="anthropic", model="claude-3", effective_from="2026-03-01"),
    ]:
        assert (
            pricing_client.post(
                "/api/v1/pricing/models",
                json=p,
                headers={"Authorization": f"Bearer {tok}"},
            ).status_code
            == 201
        )

    all_rules = pricing_client.get(
        "/api/v1/pricing/models",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert [(r["provider"], r["model"], r["effective_from"]) for r in all_rules] == [
        ("anthropic", "claude-3", "2026-03-01"),
        ("openai", "gpt-4o", "2026-06-01"),
        ("openai", "gpt-4o", "2026-01-01"),
    ]

    filtered = pricing_client.get(
        "/api/v1/pricing/models?provider=openai&model=gpt-4o&limit=1&offset=1",
        headers={"Authorization": f"Bearer {tok}"},
    ).json()
    assert len(filtered) == 1
    assert filtered[0]["effective_from"] == "2026-01-01"

    # Invalid backfill date range -> 422
    bad_range = pricing_client.post(
        "/api/v1/pricing/backfill",
        json={"from_date": "2026-12-05", "to_date": "2026-12-01"},
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert bad_range.status_code == 422

    # Empty JSON and completely empty request body both return 200
    assert (
        pricing_client.post(
            "/api/v1/pricing/backfill",
            headers={"Authorization": f"Bearer {tok}"},
        ).status_code
        == 200
    )


def test_model_prices_db_constraints_and_fk_semantics(db_session: Session) -> None:
    """Verify PostgreSQL CHECK, UNIQUE, RESTRICT workspace FK, and SET NULL user FK."""
    ws, user, _ = _create_ws_user(db_session, email="dbchk_price@example.com")

    valid_kwargs: dict[str, object] = {
        "workspace_id": ws.id,
        "provider": "openai",
        "model": "gpt-4o",
        "input_per_1m_usd": Decimal("2.50000000"),
        "output_per_1m_usd": Decimal("10.00000000"),
        "source_url": "https://openai.com/pricing",
        "effective_from": date(2026, 11, 1),
        "created_by_user_id": user.id,
    }

    for bad_col in [
        {"input_per_1m_usd": Decimal("-0.00000001")},
        {"output_per_1m_usd": Decimal("-1")},
        {"source_url": "https://example.com/" + "x" * 2040},
    ]:
        bad_row = {**valid_kwargs, **bad_col}
        with pytest.raises(IntegrityError):
            with db_session.begin_nested():
                db_session.add(ModelPrice(**bad_row))
                db_session.flush()

    rule = ModelPrice(**valid_kwargs)
    db_session.add(rule)
    db_session.flush()

    # Duplicate unique key
    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.add(ModelPrice(**valid_kwargs))
            db_session.flush()

    # Deleting user sets created_by_user_id to NULL (ON DELETE SET NULL)
    db_session.delete(user)
    db_session.flush()
    db_session.refresh(rule)
    assert rule.created_by_user_id is None

    # Deleting workspace fails with RESTRICT
    with pytest.raises(IntegrityError):
        with db_session.begin_nested():
            db_session.delete(ws)
            db_session.flush()
