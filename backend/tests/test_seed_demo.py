"""Tests for deterministic demo seed CLI generation, idempotency, --reset, and safety guards."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.cli.seed_demo import (
    DEMO_MODEL_CATALOG,
    DEMO_WORKSPACE_SLUG,
    SeedGuardError,
    ensure_cli_seed_allowed,
    generate_events,
    main,
    seed_demo,
)
from app.core.config import Settings, get_settings
from app.core.db import get_db, reset_db_connections
from app.main import create_app
from app.modules.alerts.models import Alert
from app.modules.audit.models import AuditLog
from app.modules.auth.models import Role, User
from app.modules.auth.security import hash_password
from app.modules.pricing.models import ModelPrice
from app.modules.providers.models import ProviderConnection
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace


def test_generate_events_is_deterministic_and_uses_demo_prefixes() -> None:
    """Identical (days, events_per_day, seed, reference_date) produces identical telemetry."""
    ref = date(2026, 12, 1)
    first = generate_events(days=5, events_per_day=20, seed=42, reference_date=ref)
    second = generate_events(days=5, events_per_day=20, seed=42, reference_date=ref)
    other_seed = generate_events(days=5, events_per_day=20, seed=99, reference_date=ref)

    assert len(first) == 100
    assert first == second
    assert first != other_seed
    assert all(ev["app_name"].startswith("demo-") for ev in first)
    assert all(ev["model"].startswith("demo-") for ev in first)
    assert all(ev["idempotency_key"].startswith("demo-seed-42-") for ev in first)


def test_seed_demo_idempotency_login_pricing_and_scoped_reset(
    db_session: Session,
) -> None:
    """Verify seeding, idempotent rerun, auth login, unpriced model, and safe --reset isolation."""
    # Pre-existing unrelated workspace that MUST remain completely untouched across --reset
    other_ws = Workspace(name="Protected WS", slug=f"protected-{uuid.uuid4().hex[:6]}")
    db_session.add(other_ws)
    db_session.flush()
    other_user = User(
        workspace_id=other_ws.id,
        email="protected@example.com",
        password_hash=hash_password("ProtectedPass123!"),
        role=Role.ADMIN.value,
        is_active=True,
    )
    db_session.add(other_user)
    db_session.commit()

    ref = date(2026, 12, 1)
    demo_pw = "DemoSecretPass_99!"
    res1 = seed_demo(
        db_session,
        email="demo@example.com",
        password=demo_pw,
        days=3,
        events_per_day=25,
        seed=42,
        reset=False,
        reference_date=ref,
    )
    assert res1.workspace_slug == DEMO_WORKSPACE_SLUG
    assert res1.inserted_prices == 3
    assert res1.inserted_events == 75

    # Re-running without --reset is strictly idempotent
    res2 = seed_demo(
        db_session,
        email="demo@example.com",
        password=demo_pw,
        days=3,
        events_per_day=25,
        seed=42,
        reset=False,
        reference_date=ref,
    )
    assert res2.inserted_prices == 0
    assert res2.inserted_events == 0

    # Verify priced vs unpriced rows & audit log exist cleanly
    ws_id = uuid.UUID(res1.workspace_id)
    priced_count = db_session.scalar(
        select(func.count(UsageEvent.id)).where(
            UsageEvent.workspace_id == ws_id,
            UsageEvent.cost_basis == "list_price",
        )
    )
    assert priced_count is not None and priced_count > 0

    audit_row = db_session.scalar(
        select(AuditLog).where(
            AuditLog.workspace_id == ws_id,
            AuditLog.action == "demo.seed",
        )
    )
    assert audit_row is not None
    assert demo_pw not in str(audit_row.details)

    # Verify demo user can log in via TestClient
    reset_db_connections()
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(app) as tc:
        login_resp = tc.post(
            "/api/v1/auth/login",
            json={"email": "demo@example.com", "password": demo_pw},
        )
        assert login_resp.status_code == 200
        tok = login_resp.json()["access_token"]
        unpriced = tc.get(
            "/api/v1/pricing/unpriced",
            headers={"Authorization": f"Bearer {tok}"},
        ).json()
        assert any(item["model"] == "demo-unpriced-preview" for item in unpriced)
    app.dependency_overrides.clear()
    reset_db_connections()

    # Verify --reset recreates demo workspace while preserving protected WS
    res3 = seed_demo(
        db_session,
        email="demo@example.com",
        password=demo_pw,
        days=2,
        events_per_day=10,
        seed=7,
        reset=True,
        reference_date=ref,
    )
    assert res3.reset_performed is True
    assert res3.inserted_prices == 3
    assert res3.inserted_events == 20

    # Old demo events replaced cleanly, protected WS intact
    new_ws_id = uuid.UUID(res3.workspace_id)
    assert new_ws_id != ws_id
    assert (
        db_session.scalar(
            select(func.count(ModelPrice.id)).where(ModelPrice.workspace_id == new_ws_id)
        )
        == 3
    )
    assert db_session.scalar(select(Workspace).where(Workspace.id == other_ws.id)) is not None
    assert db_session.scalar(select(User).where(User.email == "protected@example.com")) is not None


def test_seed_demo_guards_reject_unsafe_inputs(db_session: Session) -> None:
    """Verify seed_demo rejects non-demo slugs, short passwords, and email ownership collisions."""
    with pytest.raises(SeedGuardError, match="demo-"):
        seed_demo(
            db_session,
            email="demo@example.com",
            password="ValidLongPassword123!",
            workspace_slug="prod-company",
        )

    with pytest.raises(SeedGuardError, match="at least 12"):
        seed_demo(
            db_session,
            email="demo@example.com",
            password="short",
        )

    # Collision guard when email belongs to another non-demo workspace
    other_ws = Workspace(name="Real Org", slug=f"real-org-{uuid.uuid4().hex[:6]}")
    db_session.add(other_ws)
    db_session.flush()
    db_session.add(
        User(
            workspace_id=other_ws.id,
            email="demo@example.com",
            password_hash=hash_password("RealUserPassword123!"),
            role=Role.ADMIN.value,
            is_active=True,
        )
    )
    db_session.commit()

    with pytest.raises(SeedGuardError, match="another non-matching workspace"):
        seed_demo(
            db_session,
            email="demo@example.com",
            password="ValidLongPassword123!",
        )


def test_cli_main_guards_dry_run_and_no_secret_logs(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify CLI refuses non-dev env, dry-runs without --confirm, and never prints secrets."""
    secret_pw = "SuperSecretDemoPw_987654"  # noqa: S105

    def _make_settings(env: str) -> Settings:
        return Settings(
            app_env=env,  # type: ignore[arg-type]
            postgres_user="u",
            postgres_password="p",  # noqa: S106
            postgres_db="kestrel_test",
            jwt_secret_key="a" * 40,
        )

    # Refuses prod & test
    for env in ("prod", "test"):
        monkeypatch.setattr("app.cli.seed_demo.get_settings", lambda e=env: _make_settings(e))
        monkeypatch.setenv("KESTREL_DEMO_PASSWORD", secret_pw)
        rc = main(["--confirm"])
        captured = capsys.readouterr()
        assert rc == 1
        assert "Refused" in captured.err
        assert secret_pw not in captured.out + captured.err

    # Dry run without --confirm in dev exits 0 without touching DB
    monkeypatch.setattr("app.cli.seed_demo.get_settings", lambda: _make_settings("dev"))
    monkeypatch.delenv("KESTREL_DEMO_PASSWORD", raising=False)
    rc_dry = main(["--days", "2", "--events-per-day", "10"])
    dry_out = capsys.readouterr()
    assert rc_dry == 0
    assert "DRY RUN" in dry_out.out

    # Missing/short password rejected when --confirm is given
    monkeypatch.setenv("KESTREL_DEMO_PASSWORD", "too-short")
    rc_pw = main(["--confirm"])
    pw_err = capsys.readouterr()
    assert rc_pw == 1
    assert "too-short" not in pw_err.out + pw_err.err

    with pytest.raises(SeedGuardError, match="APP_ENV"):
        ensure_cli_seed_allowed(_make_settings("prod"), secret_pw)
    reset_db_connections()


def test_seed_demo_function_enforces_dev_env(
    monkeypatch: pytest.MonkeyPatch,
    db_session: Session,
) -> None:
    """Verify seed_demo() enforces APP_ENV == 'dev'."""
    secret_pw = "SuperSecretDemoPw_987654"  # noqa: S105
    monkeypatch.setenv("APP_ENV", "prod")
    get_settings.cache_clear()
    try:
        with pytest.raises(SeedGuardError, match="dev"):
            seed_demo(db_session, password=secret_pw, days=1, events_per_day=2)
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_seed_demo_allowed_on_non_perf_db_and_measure_still_refuses(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Verify seed_demo CLI works on non-_perf DB when dev while measure_analytics refuses."""
    from app.cli import measure_analytics

    secret_pw = "SuperSecretDemoPw_987654"  # noqa: S105
    monkeypatch.setenv("POSTGRES_DB", "kestrel_test")
    monkeypatch.setenv("APP_ENV", "dev")
    monkeypatch.setenv("KESTREL_DEMO_PASSWORD", secret_pw)
    get_settings.cache_clear()
    reset_db_connections()

    try:
        # 1. CLI seed_demo succeeds against kestrel_test (does NOT end with '_perf')
        rc_seed = main(["--confirm", "--days", "1", "--events-per-day", "2"])
        seed_out = capsys.readouterr()
        assert rc_seed == 0, f"Expected rc=0 on non-_perf DB, got stderr={seed_out.err!r}"
        assert "Demo seed completed:" in seed_out.out
        assert secret_pw not in seed_out.out + seed_out.err

        # 2. CLI --reset also succeeds against kestrel_test
        rc_reset = main(["--reset", "--confirm"])
        reset_out = capsys.readouterr()
        assert rc_reset == 0, f"Expected reset rc=0, got stderr={reset_out.err!r}"
        assert "deleted:        True" in reset_out.out

        # 3. measure_analytics.py STILL keeps the '_perf' database-name guard
        rc_measure = measure_analytics.main([])
        measure_out = capsys.readouterr()
        assert rc_measure == 1
        assert "refusing: not a perf database" in measure_out.err
    finally:
        reset_db_connections()
        get_settings.cache_clear()


def test_demo_prices_use_example_com_source_url(db_session: Session) -> None:
    """Verify every demo catalog spec and inserted ModelPrice uses example.com source URL."""
    priced_specs = [s for s in DEMO_MODEL_CATALOG if s.input_per_1m_usd is not None]
    assert len(priced_specs) == 3
    assert all(s.source_url == "https://example.com/kestrel-demo-prices" for s in priced_specs)

    fixed_now = datetime(2026, 12, 5, 1, 37, 0, tzinfo=UTC)
    res = seed_demo(
        db_session,
        email="demo_urls@example.com",
        password="ValidLongPassword123!",
        days=2,
        events_per_day=10,
        seed=42,
        now=fixed_now,
    )
    prices = db_session.scalars(
        select(ModelPrice).where(ModelPrice.workspace_id == uuid.UUID(res.workspace_id))
    ).all()
    assert len(prices) == 3
    assert all(p.source_url == "https://example.com/kestrel-demo-prices" for p in prices)


def test_generate_events_respects_now_and_partial_current_utc_day(db_session: Session) -> None:
    """Events never exceed now; partial day scales count and spend spike stays relative."""
    fixed_now = datetime(2026, 12, 5, 1, 37, 0, tzinfo=UTC)
    events_per_day = 2400
    days = 5

    first = generate_events(days=days, events_per_day=events_per_day, seed=42, now=fixed_now)
    second = generate_events(days=days, events_per_day=events_per_day, seed=42, now=fixed_now)
    assert first == second
    assert all(ev["occurred_at"] <= fixed_now for ev in first)

    elapsed_seconds = 1 * 3600 + 37 * 60
    expected_today = round(events_per_day * elapsed_seconds / 86_400)
    today_events = [ev for ev in first if ev["occurred_at"].date() == fixed_now.date()]
    assert len(today_events) == expected_today
    assert len(first) == (days - 1) * events_per_day + expected_today

    # Spend spike remains 2 days before now's UTC date and <= now
    spike_day = (fixed_now - timedelta(days=2)).date()
    spike_events = [
        ev
        for ev in first
        if ev["occurred_at"].date() == spike_day
        and ev["app_name"] == "demo-summarizer"
        and ev["input_tokens"] >= 6_000 * 8
    ]
    assert len(spike_events) > 0

    # Midnight UTC edge produces 0 events for current partial day
    midnight_now = datetime(2026, 12, 5, 0, 0, 0, tzinfo=UTC)
    midnight_events = generate_events(days=3, events_per_day=500, seed=42, now=midnight_now)
    assert all(ev["occurred_at"] <= midnight_now for ev in midnight_events)
    assert [ev for ev in midnight_events if ev["occurred_at"].date() == midnight_now.date()] == []

    # Seed into DB and verify analytics 30d total matches inserted_events
    res = seed_demo(
        db_session,
        email="demo_partial@example.com",
        password="ValidLongPassword123!",
        days=5,
        events_per_day=120,
        seed=42,
        now=fixed_now,
    )
    ws_id = uuid.UUID(res.workspace_id)
    future_count = db_session.scalar(
        select(func.count(UsageEvent.id)).where(
            UsageEvent.workspace_id == ws_id,
            UsageEvent.occurred_at > fixed_now,
        )
    )
    assert future_count == 0
    total_count = db_session.scalar(
        select(func.count(UsageEvent.id)).where(UsageEvent.workspace_id == ws_id)
    )
    assert total_count == res.inserted_events


def test_generate_events_baseline_error_rate_and_google_spike() -> None:
    """Baseline errors stay ~2% across providers with one 3h ~25% google spike 3d prior."""
    fixed_now = datetime(2026, 12, 10, 12, 0, 0, tzinfo=UTC)
    events = generate_events(days=10, events_per_day=2500, seed=42, now=fixed_now)
    assert len(events) > 20_000

    spike_end = fixed_now - timedelta(days=3)
    spike_start = spike_end - timedelta(hours=3)

    in_spike_google = [
        ev
        for ev in events
        if ev["provider"] == "google" and spike_start <= ev["occurred_at"] <= spike_end
    ]
    outside_spike = [
        ev
        for ev in events
        if not (ev["provider"] == "google" and spike_start <= ev["occurred_at"] <= spike_end)
    ]

    assert len(in_spike_google) >= 20
    spike_err_rate = sum(1 for ev in in_spike_google if ev["status"] == "error") / len(
        in_spike_google
    )
    assert 0.15 <= spike_err_rate <= 0.40

    overall_base_rate = sum(1 for ev in outside_spike if ev["status"] == "error") / len(
        outside_spike
    )
    assert 0.015 <= overall_base_rate <= 0.03

    for provider in ("openai", "anthropic", "google"):
        prov_rows = [ev for ev in outside_spike if ev["provider"] == provider]
        assert len(prov_rows) > 1000
        prov_rate = sum(1 for ev in prov_rows if ev["status"] == "error") / len(prov_rows)
        assert 0.015 <= prov_rate <= 0.03, f"Unexpected {provider} baseline rate: {prov_rate:.4f}"


def test_measure_analytics_endpoint_filter_validation() -> None:
    """Verify measure_analytics --endpoint parser and filter helper accept valid endpoints."""
    from app.cli import measure_analytics

    parser = measure_analytics._build_parser()
    parsed = parser.parse_args(["--endpoint", "cost_anomalies", "--endpoint", "summary"])
    assert parsed.endpoints == ["cost_anomalies", "summary"]

    sample = [("summary", "/a", {}), ("cost_anomalies", "/b", {}), ("usage_feed", "/c", {})]
    assert [name for name, _, _ in measure_analytics._filter_targets(sample, parsed.endpoints)] == [
        "summary",
        "cost_anomalies",
    ]
    assert measure_analytics._filter_targets(sample, None) == sample


def test_seed_demo_adds_viewer_providers_and_real_alerts_and_reseeds_cleanly(
    db_session: Session,
) -> None:
    """Reset has to clear alert rules and provider connections before their workspace."""
    password = "DemoSeedPassword123!"
    first = seed_demo(db_session, password=password, now=datetime.now(UTC))

    def snapshot() -> tuple[list[str], int, set[str]]:
        workspace = db_session.scalars(
            select(Workspace).where(Workspace.slug == DEMO_WORKSPACE_SLUG)
        ).one()
        roles = sorted(
            db_session.scalars(select(User.role).where(User.workspace_id == workspace.id))
        )
        providers = db_session.scalar(
            select(func.count(ProviderConnection.id)).where(
                ProviderConnection.workspace_id == workspace.id
            )
        )
        statuses = set(
            db_session.scalars(select(Alert.status).where(Alert.workspace_id == workspace.id))
        )
        return roles, providers or 0, statuses

    assert snapshot() == (["admin", "viewer"], 3, {"firing", "resolved"})

    again = seed_demo(db_session, password=password, now=datetime.now(UTC))
    assert again.inserted_events == 0 or again.inserted_events < first.inserted_events
    assert snapshot()[:2] == (["admin", "viewer"], 3)

    refreshed = seed_demo(db_session, password=password, reset=True, now=datetime.now(UTC))
    assert refreshed.reset_performed
    assert snapshot() == (["admin", "viewer"], 3, {"firing", "resolved"})
