"""Standalone APScheduler background worker for provider health checks and alert evaluation."""

import signal
from collections.abc import Callable
from datetime import datetime

import httpx
import structlog
from apscheduler.schedulers.blocking import BlockingScheduler
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.db import get_session_factory
from app.core.logging import setup_logging
from app.modules.alerts.models import AlertRule
from app.modules.alerts.service import evaluate_workspace_alerts
from app.modules.providers.models import ProviderConnection
from app.modules.providers.service import execute_provider_probe_for_connection

logger = structlog.get_logger()


def run_health_check_cycle(
    *,
    session_factory: Callable[[], Session] | None = None,
    settings: Settings | None = None,
    http_client: httpx.Client | None = None,
) -> int:
    """Probe all enabled provider connections across workspaces and record health checks."""
    resolved_settings = settings or get_settings()
    resolved_factory = session_factory or get_session_factory()

    with resolved_factory() as db:
        connection_ids = list(
            db.scalars(
                select(ProviderConnection.id)
                .where(ProviderConnection.is_enabled.is_(True))
                .order_by(ProviderConnection.created_at.asc(), ProviderConnection.id.asc())
            ).all()
        )

    checked = 0
    for conn_id in connection_ids:
        with resolved_factory() as db:
            conn = db.get(ProviderConnection, conn_id)
            if conn is None or not conn.is_enabled:
                continue
            execute_provider_probe_for_connection(
                db,
                conn=conn,
                settings=resolved_settings,
                actor_user=None,
                http_client=http_client,
                fail_closed_on_key_error=False,
            )
            checked += 1

    logger.info("worker_health_check_cycle_complete", connections_checked=checked)
    return checked


def run_alert_evaluation_cycle(
    *,
    session_factory: Callable[[], Session] | None = None,
    now: datetime | None = None,
) -> int:
    """Evaluate enabled alert rules across all workspaces that have active rules."""
    resolved_factory = session_factory or get_session_factory()

    with resolved_factory() as db:
        workspace_ids = list(
            db.scalars(
                select(AlertRule.workspace_id)
                .where(AlertRule.is_enabled.is_(True))
                .distinct()
                .order_by(AlertRule.workspace_id.asc())
            ).all()
        )

    evaluated_workspaces = 0
    for workspace_id in workspace_ids:
        with resolved_factory() as db:
            evaluate_workspace_alerts(
                db,
                workspace_id=workspace_id,
                now=now,
                record_audit=False,
            )
            evaluated_workspaces += 1

    logger.info("worker_alert_evaluation_cycle_complete", workspaces_evaluated=evaluated_workspaces)
    return evaluated_workspaces


def create_scheduler(
    *,
    settings: Settings | None = None,
    session_factory: Callable[[], Session] | None = None,
) -> BlockingScheduler:
    """Build a configured APScheduler instance decoupled from the FastAPI web process."""
    resolved_settings = settings or get_settings()
    scheduler = BlockingScheduler(timezone="UTC")
    scheduler.add_job(
        run_health_check_cycle,
        trigger="interval",
        seconds=resolved_settings.health_check_interval_seconds,
        id="provider_health_check_cycle",
        max_instances=1,
        coalesce=True,
        kwargs={
            "session_factory": session_factory,
            "settings": resolved_settings,
        },
    )
    scheduler.add_job(
        run_alert_evaluation_cycle,
        trigger="interval",
        seconds=resolved_settings.alert_evaluation_interval_seconds,
        id="alert_evaluation_cycle",
        max_instances=1,
        coalesce=True,
        kwargs={
            "session_factory": session_factory,
        },
    )
    return scheduler


def main() -> None:
    """Entrypoint for running the standalone background health-check worker."""
    settings = get_settings()
    setup_logging(settings)
    scheduler = create_scheduler(settings=settings)

    def _handle_shutdown(signum: int, _frame: object) -> None:
        logger.info("worker_shutdown_signal", signum=signum)
        if scheduler.running:
            scheduler.shutdown(wait=False)

    signal.signal(signal.SIGINT, _handle_shutdown)
    signal.signal(signal.SIGTERM, _handle_shutdown)

    logger.info(
        "worker_starting",
        interval_seconds=settings.health_check_interval_seconds,
        alert_interval_seconds=settings.alert_evaluation_interval_seconds,
        timeout_seconds=settings.health_check_timeout_seconds,
    )
    try:
        scheduler.start()
    except (KeyboardInterrupt, SystemExit):
        logger.info("worker_stopped")


if __name__ == "__main__":
    main()
