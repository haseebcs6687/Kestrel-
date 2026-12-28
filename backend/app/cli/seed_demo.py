"""Deterministic demo dataset generator CLI with strict dev-only safety guards."""

from __future__ import annotations

import argparse
import os
import random
import secrets
import sys
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_session_factory
from app.modules.alerts import service as alerts_service
from app.modules.alerts.models import Alert, AlertRule
from app.modules.api_keys.models import ApiKey
from app.modules.audit import service as audit_service
from app.modules.audit.models import AuditLog
from app.modules.auth.models import RefreshToken, Role, User
from app.modules.auth.security import hash_password
from app.modules.pricing.cost import compute_cost_usd, select_price
from app.modules.pricing.models import ModelPrice
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck
from app.modules.usage.models import UsageEvent
from app.modules.workspaces.models import Workspace

DEMO_WORKSPACE_NAME = "Kestrel Demo Workspace"
DEMO_WORKSPACE_SLUG = "demo-kestrel"
DEMO_PASSWORD_ENV_VAR = "KESTREL_DEMO_PASSWORD"  # noqa: S105
DEMO_VIEWER_EMAIL = "demo-viewer@example.com"
DEMO_PRICE_SOURCE_URL = "https://example.com/kestrel-demo-prices"
MIN_DEMO_PASSWORD_LEN = 12
INSERT_CHUNK_SIZE = 2000
SECONDS_PER_DAY = 86_400

DEMO_APPS: tuple[str, ...] = (
    "demo-support-bot",
    "demo-summarizer",
    "demo-code-reviewer",
    "demo-sql-copilot",
)

DEMO_ERROR_TYPES: tuple[str, ...] = (
    "Timeout",
    "RateLimitExceeded",
    "ProviderUnavailable",
)


@dataclass(frozen=True, slots=True)
class DemoModelSpec:
    """Catalog specification for a synthetic demo model."""

    provider: str
    model: str
    input_per_1m_usd: Decimal | None
    output_per_1m_usd: Decimal | None
    source_url: str | None
    weight: int


DEMO_MODEL_CATALOG: tuple[DemoModelSpec, ...] = (
    DemoModelSpec(
        provider="openai",
        model="demo-gpt-4o",
        input_per_1m_usd=Decimal("2.50000000"),
        output_per_1m_usd=Decimal("10.00000000"),
        source_url=DEMO_PRICE_SOURCE_URL,
        weight=40,
    ),
    DemoModelSpec(
        provider="anthropic",
        model="demo-claude-sonnet",
        input_per_1m_usd=Decimal("3.00000000"),
        output_per_1m_usd=Decimal("15.00000000"),
        source_url=DEMO_PRICE_SOURCE_URL,
        weight=30,
    ),
    DemoModelSpec(
        provider="google",
        model="demo-gemini-flash",
        input_per_1m_usd=Decimal("0.07500000"),
        output_per_1m_usd=Decimal("0.30000000"),
        source_url=DEMO_PRICE_SOURCE_URL,
        weight=20,
    ),
    DemoModelSpec(
        provider="openai",
        model="demo-unpriced-preview",
        input_per_1m_usd=None,
        output_per_1m_usd=None,
        source_url=None,
        weight=10,
    ),
)


class SeedGuardError(RuntimeError):
    """Raised when demo seed safety invariants reject execution."""


@dataclass(frozen=True, slots=True)
class SeedResult:
    """Summary counters produced by a deterministic demo seed run."""

    workspace_id: str
    workspace_slug: str
    email: str
    inserted_prices: int
    inserted_events: int
    inserted_by_provider: dict[str, int]
    total_generated_events: int
    reset_performed: bool


def _resolve_anchor_now(
    *,
    now: datetime | None,
    reference_date: date | None,
) -> datetime:
    """Resolve the UTC anchor timestamp for deterministic or real-time seeding."""
    if now is not None:
        return now.astimezone(UTC) if now.tzinfo is not None else now.replace(tzinfo=UTC)
    if reference_date is not None:
        return datetime.combine(reference_date, time.max, tzinfo=UTC)
    return datetime.now(UTC)


def generate_events(
    *,
    days: int,
    events_per_day: int,
    seed: int,
    reference_date: date | None = None,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Generate deterministic usage telemetry event dicts using random.Random(seed)."""
    if days < 1 or days > 365:
        raise ValueError("days must be between 1 and 365")
    if events_per_day < 1 or events_per_day > 50_000:
        raise ValueError("events_per_day must be between 1 and 50000")

    effective_now = _resolve_anchor_now(now=now, reference_date=reference_date)
    anchor_date = effective_now.date()
    spike_window_end = effective_now - timedelta(days=3)
    spike_window_start = spike_window_end - timedelta(hours=3)

    rng = random.Random(seed)  # noqa: S311
    models = list(DEMO_MODEL_CATALOG)
    weights = [m.weight for m in models]
    spike_count = max(5, events_per_day // 10)

    events: list[dict[str, Any]] = []
    # Oldest day -> newest day for deterministic ordering regardless of days window expansion
    for day_offset in range(days - 1, -1, -1):
        event_day = anchor_date - timedelta(days=day_offset)
        day_start = datetime.combine(event_day, time.min, tzinfo=UTC)
        if day_offset == 0:
            elapsed_seconds = max(0.0, (effective_now - day_start).total_seconds())
            day_events = max(0, round(events_per_day * elapsed_seconds / SECONDS_PER_DAY))
            max_second = max(0, min(SECONDS_PER_DAY - 1, int(elapsed_seconds)))
        else:
            day_events = events_per_day
            max_second = SECONDS_PER_DAY - 1

        for idx in range(day_events):
            spec = rng.choices(models, weights=weights, k=1)[0]
            app_name = rng.choice(DEMO_APPS)

            second_of_day = rng.randint(0, max_second)
            occurred_at = day_start + timedelta(seconds=second_of_day)

            input_tokens = rng.randint(120, 12_000)
            output_tokens = rng.randint(40, 3_500)
            token_source = "measured" if rng.random() < 0.92 else "estimated"
            latency_ms = rng.randint(140, 4_200)

            err_roll = rng.random()
            in_google_error_spike = (
                spec.provider == "google" and spike_window_start <= occurred_at <= spike_window_end
            )
            error_prob = 0.25 if in_google_error_spike else 0.02
            is_error = err_roll < error_prob
            status = "error" if is_error else "success"
            error_type = rng.choice(DEMO_ERROR_TYPES) if is_error else None
            if is_error and rng.random() < 0.5:
                output_tokens = 0

            # Deterministic synthetic spend spike on demo-summarizer 2 days before anchor_date
            if day_offset == 2 and idx < spike_count:
                spec = DEMO_MODEL_CATALOG[1]
                app_name = "demo-summarizer"
                input_tokens = max(input_tokens, 6_000) * 8
                output_tokens = max(output_tokens, 2_000) * 10
                status = "success"
                error_type = None

            events.append(
                {
                    "idempotency_key": f"demo-seed-{seed}-{event_day.isoformat()}-{idx:05d}",
                    "occurred_at": occurred_at,
                    "app_name": app_name,
                    "provider": spec.provider,
                    "model": spec.model,
                    "input_tokens": input_tokens,
                    "output_tokens": output_tokens,
                    "total_tokens": input_tokens + output_tokens,
                    "token_source": token_source,
                    "latency_ms": latency_ms,
                    "status": status,
                    "error_type": error_type,
                }
            )
    return events


def _delete_demo_workspace(session: Session, workspace: Workspace) -> None:
    """Safely delete a demo-prefixed workspace and all of its scoped rows."""
    if not workspace.slug.startswith("demo-"):
        raise SeedGuardError(f"Refusing reset on non-demo workspace slug '{workspace.slug}'")

    ws_id = workspace.id
    user_ids_stmt = select(User.id).where(User.workspace_id == ws_id)
    session.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(user_ids_stmt)))
    session.execute(delete(Alert).where(Alert.workspace_id == ws_id))
    session.execute(delete(AlertRule).where(AlertRule.workspace_id == ws_id))
    session.execute(delete(ProviderHealthCheck).where(ProviderHealthCheck.workspace_id == ws_id))
    session.execute(delete(ProviderConnection).where(ProviderConnection.workspace_id == ws_id))
    session.execute(delete(AuditLog).where(AuditLog.workspace_id == ws_id))
    session.execute(delete(UsageEvent).where(UsageEvent.workspace_id == ws_id))
    session.execute(delete(ModelPrice).where(ModelPrice.workspace_id == ws_id))
    session.execute(delete(ApiKey).where(ApiKey.workspace_id == ws_id))
    session.execute(delete(User).where(User.workspace_id == ws_id))
    session.execute(delete(Workspace).where(Workspace.id == ws_id))
    session.flush()


def _assert_dev_and_demo_slug(workspace_slug: str) -> None:
    """Enforce dev-only environment and demo-prefixed workspace slug guards (ADR-043)."""
    settings = get_settings()
    if settings.app_env != "dev":
        raise SeedGuardError(
            f"Refused: seed_demo is strictly dev-only (APP_ENV='{settings.app_env}')."
        )
    if not workspace_slug.startswith("demo-"):
        raise SeedGuardError("Workspace slug must start with 'demo-'")


def reset_demo(
    session: Session,
    *,
    workspace_slug: str = DEMO_WORKSPACE_SLUG,
) -> bool:
    """Delete ONLY the demo-prefixed workspace and commit, leaving 0 demo rows."""
    _assert_dev_and_demo_slug(workspace_slug)

    existing_ws = session.scalar(select(Workspace).where(Workspace.slug == workspace_slug))
    if existing_ws is None:
        return False

    _delete_demo_workspace(session, existing_ws)
    session.commit()
    return True


# (name, provider type, model, health checks oldest to newest as (status, latency, error type))
DEMO_PROVIDERS: tuple[tuple[str, str, str, tuple[tuple[str, int | None, str | None], ...]], ...] = (
    (
        "demo-openai-compatible",
        "openai_compatible",
        "demo-gpt-4o",
        (("healthy", 212, None), ("healthy", 198, None), ("healthy", 205, None)),
    ),
    (
        "demo-gemini",
        "gemini",
        "demo-gemini-flash",
        (("healthy", 340, None), ("unhealthy", None, "timeout"), ("degraded", 2900, None)),
    ),
    (
        "demo-ollama",
        "ollama",
        "demo-llama",
        (("healthy", 41, None), ("healthy", 38, None), ("healthy", 44, None)),
    ),
)

# (name, metric, threshold, window minutes, provider scope, severity)
DEMO_ALERT_RULES: tuple[tuple[str, str, str, int, str | None, str], ...] = (
    ("Google error rate", "error_rate", "0.10", 1440, "google", "critical"),
    ("p95 latency over 3 s", "latency_p95_ms", "3000", 1440, None, "warning"),
    ("Daily spend over $5", "cost_usd_daily", "5", 1440, None, "info"),
)


def _ensure_viewer(session: Session, *, workspace: Workspace, email: str) -> None:
    """Create the read-only account. Its password is random and never shown to anyone."""
    existing = session.scalar(select(User).where(User.email == email))
    if existing is not None:
        if existing.workspace_id != workspace.id or existing.role != Role.VIEWER.value:
            raise SeedGuardError(f"Email '{email}' is already used by a non-viewer account")
        return
    session.add(
        User(
            workspace_id=workspace.id,
            email=email,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role=Role.VIEWER.value,
            is_active=True,
        )
    )
    session.flush()


def _seed_providers(session: Session, *, workspace: Workspace, user: User, now: datetime) -> None:
    """Add sample connections with a short health history, once per workspace."""
    if session.scalar(
        select(ProviderConnection.id)
        .where(ProviderConnection.workspace_id == workspace.id)
        .limit(1)
    ):
        return
    for name, provider_type, model, checks in DEMO_PROVIDERS:
        connection = ProviderConnection(
            workspace_id=workspace.id,
            name=name,
            provider_type=provider_type,
            # ".invalid" never resolves, so a probe cannot reach a real service.
            base_url="https://provider.invalid/v1",
            default_model=model,
            created_by_user_id=user.id,
        )
        session.add(connection)
        session.flush()
        for age, (status, latency_ms, error_type) in enumerate(reversed(checks)):
            session.add(
                ProviderHealthCheck(
                    workspace_id=workspace.id,
                    provider_connection_id=connection.id,
                    status=status,
                    latency_ms=latency_ms,
                    error_type=error_type,
                    checked_at=now - timedelta(hours=age),
                )
            )
    session.flush()


def _seed_alerts(session: Session, *, workspace: Workspace, user: User, now: datetime) -> None:
    """Add sample rules and let the real evaluator produce the incidents, once per workspace."""
    if session.scalar(select(AlertRule.id).where(AlertRule.workspace_id == workspace.id).limit(1)):
        return
    for name, metric, threshold, window_minutes, provider, severity in DEMO_ALERT_RULES:
        session.add(
            AlertRule(
                workspace_id=workspace.id,
                name=name,
                metric=metric,
                comparator="gt",
                threshold=Decimal(threshold),
                window_minutes=window_minutes,
                scope_provider=provider,
                severity=severity,
                is_enabled=True,
                created_by_user_id=user.id,
            )
        )
    session.flush()
    # First at the end of the synthetic spend spike (two days back), then now. The spend incident
    # that the first run opens is resolved by the second.
    spike_day_end = datetime.combine(now.date() - timedelta(days=2), time.max, tzinfo=UTC)
    for moment in (spike_day_end, now):
        alerts_service.evaluate_workspace_alerts(session, workspace_id=workspace.id, now=moment)


def seed_demo(
    session: Session,
    *,
    email: str = "demo@example.com",
    password: str,
    viewer_email: str = DEMO_VIEWER_EMAIL,
    days: int = 30,
    events_per_day: int = 100,
    seed: int = 42,
    reset: bool = False,
    workspace_slug: str = DEMO_WORKSPACE_SLUG,
    reference_date: date | None = None,
    now: datetime | None = None,
) -> SeedResult:
    """Populate deterministic demo workspace, user, pricing rules, and telemetry events."""
    _assert_dev_and_demo_slug(workspace_slug)
    normalized_email = email.strip().lower()
    if not normalized_email or "@" not in normalized_email:
        raise SeedGuardError("Demo email must be a valid email address")
    normalized_viewer = viewer_email.strip().lower()
    if "@" not in normalized_viewer or normalized_viewer == normalized_email:
        raise SeedGuardError("Viewer email must be a valid address different from the demo email")
    if len(password) < MIN_DEMO_PASSWORD_LEN:
        raise SeedGuardError(
            f"Demo password must be at least {MIN_DEMO_PASSWORD_LEN} characters long"
        )

    existing_ws = session.scalar(select(Workspace).where(Workspace.slug == workspace_slug))
    existing_user = session.scalar(select(User).where(User.email == normalized_email))

    if existing_user is not None and (
        existing_ws is None or existing_user.workspace_id != existing_ws.id
    ):
        raise SeedGuardError(
            f"Email '{normalized_email}' belongs to another non-matching workspace; aborting."
        )

    reset_performed = False
    if reset and existing_ws is not None:
        _delete_demo_workspace(session, existing_ws)
        existing_ws = None
        existing_user = None
        reset_performed = True

    if existing_ws is None:
        workspace = Workspace(name=DEMO_WORKSPACE_NAME, slug=workspace_slug)
        session.add(workspace)
        session.flush()
    else:
        workspace = existing_ws

    if existing_user is None:
        user = User(
            workspace_id=workspace.id,
            email=normalized_email,
            password_hash=hash_password(password),
            role=Role.ADMIN.value,
            is_active=True,
        )
        session.add(user)
        session.flush()
    else:
        user = existing_user

    _ensure_viewer(session, workspace=workspace, email=normalized_viewer)

    effective_now = _resolve_anchor_now(now=now, reference_date=reference_date)
    anchor_date = effective_now.date()
    effective_from_date = anchor_date - timedelta(days=days + 1)

    inserted_prices = 0
    for spec in DEMO_MODEL_CATALOG:
        if spec.input_per_1m_usd is None or spec.output_per_1m_usd is None:
            continue
        stmt = (
            pg_insert(ModelPrice)
            .values(
                workspace_id=workspace.id,
                provider=spec.provider,
                model=spec.model,
                input_per_1m_usd=spec.input_per_1m_usd,
                output_per_1m_usd=spec.output_per_1m_usd,
                source_url=spec.source_url or DEMO_PRICE_SOURCE_URL,
                effective_from=effective_from_date,
                created_by_user_id=user.id,
            )
            .on_conflict_do_nothing(
                constraint="uq_model_prices_workspace_provider_model_effective_from"
            )
            .returning(ModelPrice.id)
        )
        if session.scalar(stmt) is not None:
            inserted_prices += 1

    session.flush()
    workspace_prices = session.scalars(
        select(ModelPrice).where(ModelPrice.workspace_id == workspace.id)
    ).all()

    raw_events = generate_events(
        days=days,
        events_per_day=events_per_day,
        seed=seed,
        reference_date=reference_date,
        now=effective_now,
    )

    price_cache: dict[tuple[str, str, date], Any] = {}
    rows_to_insert: list[dict[str, Any]] = []
    for ev in raw_events:
        occurred_on = ev["occurred_at"].astimezone(UTC).date()
        cache_key = (ev["provider"], ev["model"], occurred_on)
        if cache_key not in price_cache:
            price_cache[cache_key] = select_price(
                workspace_prices, ev["provider"], ev["model"], occurred_on
            )
        snap = price_cache[cache_key]
        if snap is not None:
            input_price = snap.input_per_1m_usd
            output_price = snap.output_per_1m_usd
            estimated_cost = compute_cost_usd(
                ev["input_tokens"],
                ev["output_tokens"],
                snap.input_per_1m_usd,
                snap.output_per_1m_usd,
            )
            cost_basis = "list_price"
        else:
            input_price = None
            output_price = None
            estimated_cost = None
            cost_basis = "none"

        rows_to_insert.append(
            {
                **ev,
                "workspace_id": workspace.id,
                "input_price_per_1m_usd": input_price,
                "output_price_per_1m_usd": output_price,
                "estimated_cost_usd": estimated_cost,
                "cost_basis": cost_basis,
            }
        )

    inserted_events = 0
    inserted_by_provider: dict[str, int] = {}
    for start in range(0, len(rows_to_insert), INSERT_CHUNK_SIZE):
        chunk = rows_to_insert[start : start + INSERT_CHUNK_SIZE]
        insert_stmt = (
            pg_insert(UsageEvent)
            .values(chunk)
            .on_conflict_do_nothing(
                index_elements=["workspace_id", "idempotency_key"],
                index_where=text("idempotency_key IS NOT NULL"),
            )
            .returning(UsageEvent.provider)
        )
        inserted_providers = session.scalars(insert_stmt).all()
        inserted_events += len(inserted_providers)
        for prov in inserted_providers:
            inserted_by_provider[prov] = inserted_by_provider.get(prov, 0) + 1

    _seed_providers(session, workspace=workspace, user=user, now=effective_now)
    _seed_alerts(session, workspace=workspace, user=user, now=effective_now)

    audit_service.record(
        session,
        workspace_id=workspace.id,
        action="demo.seed",
        actor_type="system",
        actor_user_id=user.id,
        target_type="workspace",
        target_id=str(workspace.id),
        details={
            "workspace_slug": workspace.slug,
            "seed": seed,
            "days": days,
            "events_per_day": events_per_day,
            "inserted_prices": inserted_prices,
            "inserted_events": inserted_events,
            "reset_performed": reset_performed,
        },
    )
    session.commit()

    return SeedResult(
        workspace_id=str(workspace.id),
        workspace_slug=workspace.slug,
        email=user.email,
        inserted_prices=inserted_prices,
        inserted_events=inserted_events,
        inserted_by_provider=dict(sorted(inserted_by_provider.items())),
        total_generated_events=len(raw_events),
        reset_performed=reset_performed,
    )


def ensure_cli_seed_allowed(settings: Settings, demo_password: str | None) -> str:
    """Enforce dev-environment and non-empty strong password guards for CLI execution."""
    if settings.app_env != "dev":
        raise SeedGuardError(
            f"Demo seed CLI refuses to run in APP_ENV='{settings.app_env}' (requires 'dev')."
        )
    if not demo_password or len(demo_password) < MIN_DEMO_PASSWORD_LEN:
        raise SeedGuardError(
            f"{DEMO_PASSWORD_ENV_VAR} must be set to at least {MIN_DEMO_PASSWORD_LEN} characters."
        )
    return demo_password


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli.seed_demo",
        description="Seed deterministic demo pricing and telemetry data (dev only).",
    )
    parser.add_argument("--days", type=int, default=30, help="Number of days (1..365).")
    parser.add_argument(
        "--events-per-day",
        type=int,
        default=100,
        help="Deterministic events generated per day (1..50000).",
    )
    parser.add_argument("--seed", type=int, default=42, help="Deterministic PRNG seed.")
    parser.add_argument(
        "--email",
        type=str,
        default="demo@example.com",
        help="Demo admin account email.",
    )
    parser.add_argument(
        "--viewer-email",
        type=str,
        default=DEMO_VIEWER_EMAIL,
        help="Read-only demo account. Set DEMO_VIEWER_EMAIL to the same address for the API.",
    )
    parser.add_argument(
        "--refresh",
        action="store_true",
        help="Delete the demo workspace and seed it again, so the data ends at today.",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Delete only the demo-prefixed workspace and leave 0 demo rows.",
    )
    parser.add_argument(
        "--confirm",
        action="store_true",
        help="Confirm writing to the dev database (required; without it, prints dry-run plan).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint validating guards, running dry-run or seeding, and exiting cleanly."""
    parser = _build_parser()
    args = parser.parse_args(argv)
    if args.reset and args.refresh:
        print("Error: use either --reset or --refresh, not both.", file=sys.stderr)
        return 2

    if args.days < 1 or args.days > 365:
        print("Error: --days must be between 1 and 365.", file=sys.stderr)
        return 2
    if args.events_per_day < 1 or args.events_per_day > 50_000:
        print("Error: --events-per-day must be between 1 and 50000.", file=sys.stderr)
        return 2

    settings = get_settings()
    if settings.app_env != "dev":
        print(
            f"Refused: seed_demo is strictly dev-only (APP_ENV='{settings.app_env}').",
            file=sys.stderr,
        )
        return 1

    total_events = args.days * args.events_per_day
    if not args.confirm:
        print(
            "DRY RUN (pass --confirm to execute):\n"
            f"  app_env:        {settings.app_env}\n"
            f"  workspace_slug: {DEMO_WORKSPACE_SLUG}\n"
            f"  email:          {args.email.strip().lower()}\n"
            f"  days:           {args.days}\n"
            f"  events_per_day: {args.events_per_day}\n"
            f"  total_events:   {total_events}\n"
            f"  seed:           {args.seed}\n"
            f"  reset:          {args.reset}\n"
            f"  refresh:        {args.refresh}"
        )
        return 0

    demo_password: str | None = None
    if not args.reset:
        try:
            demo_password = ensure_cli_seed_allowed(settings, os.environ.get(DEMO_PASSWORD_ENV_VAR))
        except SeedGuardError as exc:
            print(f"Refused: {exc}", file=sys.stderr)
            return 1

    session_factory = get_session_factory()
    with session_factory() as session:
        try:
            if args.reset:
                deleted = reset_demo(session, workspace_slug=DEMO_WORKSPACE_SLUG)
                print(
                    "Demo reset completed:\n"
                    f"  workspace_slug: {DEMO_WORKSPACE_SLUG}\n"
                    f"  deleted:        {deleted}\n"
                    "  usage_events:   0\n"
                    "  model_prices:   0"
                )
                return 0

            if demo_password is None:
                raise SeedGuardError(f"{DEMO_PASSWORD_ENV_VAR} is required.")
            result = seed_demo(
                session,
                email=args.email,
                password=demo_password,
                viewer_email=args.viewer_email,
                days=args.days,
                events_per_day=args.events_per_day,
                seed=args.seed,
                reset=args.refresh,
                now=datetime.now(UTC),
            )
        except SeedGuardError as exc:
            session.rollback()
            print(f"Refused: {exc}", file=sys.stderr)
            return 1

    print(
        "Demo seed completed:\n"
        f"  workspace_slug:  {result.workspace_slug}\n"
        f"  workspace_id:    {result.workspace_id}\n"
        f"  email:           {result.email}\n"
        f"  reset_performed: {result.reset_performed}\n"
        f"  inserted_prices: {result.inserted_prices}\n"
        f"  inserted_events: {result.inserted_events}/{result.total_generated_events}\n"
        f"  per_provider:    {result.inserted_by_provider}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
