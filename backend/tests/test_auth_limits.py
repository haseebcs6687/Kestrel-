"""Sign-in rate limiting and the password-less read-only demo account."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import CSRF_HEADER_NAME, CSRF_HEADER_VALUE, get_settings
from app.core.db import get_db, reset_db_connections
from app.core.rate_limit import SlidingWindowLimiter
from app.main import create_app
from app.modules.auth.limits import (
    DEMO_LOGINS_PER_CLIENT_PER_MINUTE,
    FAILED_LOGINS_PER_CLIENT_AND_EMAIL,
    FAILED_LOGINS_PER_EMAIL,
)
from app.modules.auth.models import Role, User
from app.modules.auth.security import hash_password
from app.modules.workspaces.models import Workspace

PASSWORD = "CorrectHorse123!"
CSRF = {CSRF_HEADER_NAME: CSRF_HEADER_VALUE}


@pytest.fixture
def make_client(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> Generator:
    """Build API clients bound to the test transaction, optionally with a demo account set."""
    clients: list[TestClient] = []

    def build(demo_email: str = "", address: str = "testclient") -> TestClient:
        monkeypatch.setenv("DEMO_VIEWER_EMAIL", demo_email)
        get_settings.cache_clear()
        reset_db_connections()
        app = create_app()
        app.dependency_overrides[get_db] = lambda: db_session
        client = TestClient(app, client=(address, 50000))
        clients.append(client)
        return client

    yield build
    for client in clients:
        client.close()
    get_settings.cache_clear()
    reset_db_connections()


def _user(db: Session, email: str, *, role: Role, slug: str) -> User:
    workspace = Workspace(name=slug, slug=slug)
    db.add(workspace)
    db.flush()
    user = User(
        workspace_id=workspace.id,
        email=email,
        password_hash=hash_password(PASSWORD),
        role=role.value,
        is_active=True,
    )
    db.add(user)
    db.commit()
    return user


def _login(client: TestClient, email: str, password: str):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def test_limiter_window_slides_and_reports_wait() -> None:
    clock = [100.0]
    limiter = SlidingWindowLimiter(limit=2, window_seconds=10, clock=lambda: clock[0])

    assert limiter.acquire("k") == 0
    clock[0] = 104.0
    assert limiter.acquire("k") == 0
    assert limiter.acquire("k") == 6
    assert limiter.acquire("other") == 0
    clock[0] = 110.0
    assert limiter.acquire("k") == 0


def test_limiter_release_reset_and_eviction() -> None:
    limiter = SlidingWindowLimiter(limit=1, window_seconds=60, max_keys=2)

    assert limiter.acquire("a") == 0
    limiter.release("a")
    assert limiter.acquire("a") == 0
    limiter.reset("a")
    assert limiter.acquire("a") == 0
    assert limiter.acquire("b") == 0
    assert limiter.acquire("c") == 0  # evicts "a", the idlest key
    assert limiter.acquire("a") == 0
    assert limiter.acquire("c") > 0


def test_repeated_wrong_passwords_are_blocked_even_for_the_right_one(
    make_client, db_session: Session
) -> None:
    _user(db_session, "target@example.com", role=Role.ADMIN, slug="limit-ws")
    client = make_client()

    for _ in range(FAILED_LOGINS_PER_CLIENT_AND_EMAIL):
        assert _login(client, "target@example.com", "wrong-password").status_code == 401
    blocked = _login(client, "Target@Example.com", PASSWORD)

    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0


def test_successful_logins_are_never_counted(make_client, db_session: Session) -> None:
    _user(db_session, "busy@example.com", role=Role.ADMIN, slug="busy-ws")
    client = make_client()

    for _ in range(FAILED_LOGINS_PER_CLIENT_AND_EMAIL + 2):
        assert _login(client, "busy@example.com", PASSWORD).status_code == 200


def test_guesses_from_many_addresses_still_hit_the_per_email_limit(
    make_client, db_session: Session
) -> None:
    _user(db_session, "spray@example.com", role=Role.ADMIN, slug="spray-ws")
    client = make_client()
    limiters = client.app.state.auth_limiters
    for _ in range(FAILED_LOGINS_PER_EMAIL):
        assert limiters.email.acquire("spray@example.com") == 0

    other = TestClient(client.app, client=("203.0.113.9", 50000))

    assert _login(other, "spray@example.com", PASSWORD).status_code == 429


def test_demo_login_is_absent_unless_configured(make_client, db_session: Session) -> None:
    _user(db_session, "viewer@example.com", role=Role.VIEWER, slug="demo-off")

    assert make_client().post("/api/v1/auth/demo-login", headers=CSRF).status_code == 404


@pytest.mark.parametrize(
    ("role", "slug"), [(Role.ADMIN, "demo-admin"), (Role.VIEWER, "real-company")]
)
def test_demo_login_refuses_admins_and_non_demo_workspaces(
    make_client, db_session: Session, role: Role, slug: str
) -> None:
    _user(db_session, "misconfigured@example.com", role=role, slug=slug)
    client = make_client(demo_email="misconfigured@example.com")

    assert client.post("/api/v1/auth/demo-login", headers=CSRF).status_code == 404


def test_demo_viewer_can_read_but_cannot_write_or_change_the_password(
    make_client, db_session: Session
) -> None:
    _user(db_session, "guest@example.com", role=Role.VIEWER, slug="demo-guest")
    client = make_client(demo_email=" Guest@Example.com ")

    assert client.post("/api/v1/auth/demo-login").status_code == 403  # CSRF header required
    signed_in = client.post("/api/v1/auth/demo-login", headers=CSRF)
    assert signed_in.status_code == 200
    assert "kestrel_refresh" in signed_in.cookies
    auth = {"Authorization": f"Bearer {signed_in.json()['access_token']}"}

    assert client.get("/api/v1/auth/me", headers=auth).json()["role"] == "viewer"
    assert client.get("/api/v1/alerts", headers=auth).status_code == 200
    assert client.get("/api/v1/api-keys", headers=auth).status_code == 403
    assert client.post("/api/v1/alerts/evaluate", headers=auth).status_code == 403
    changed = client.post(
        "/api/v1/auth/change-password",
        headers=auth,
        json={"current_password": PASSWORD, "new_password": "AnotherPassword123!"},
    )
    assert changed.status_code == 403
    assert changed.json()["detail"] == "Password changes are disabled for the demo account"


def test_demo_login_is_rate_limited_per_address(make_client, db_session: Session) -> None:
    _user(db_session, "guest@example.com", role=Role.VIEWER, slug="demo-rate")
    client = make_client(demo_email="guest@example.com")

    for _ in range(DEMO_LOGINS_PER_CLIENT_PER_MINUTE):
        assert client.post("/api/v1/auth/demo-login", headers=CSRF).status_code == 200

    assert client.post("/api/v1/auth/demo-login", headers=CSRF).status_code == 429
