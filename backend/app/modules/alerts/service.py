"""Business logic for alert rule management, evaluation, deduplication, and acknowledgement."""

import uuid
from datetime import UTC, datetime
from typing import cast

import structlog
from sqlalchemy.orm import Session

from app.core.metrics import record_alert_evaluation
from app.modules.alerts.evaluator import (
    build_dedupe_key,
    compare_threshold,
    decide_alert_transition,
    format_alert_summary,
)
from app.modules.alerts.models import Alert, AlertRule
from app.modules.alerts.repository import AlertRepository
from app.modules.alerts.schemas import (
    AlertComparatorLiteral,
    AlertEvaluateResponse,
    AlertMetricLiteral,
    AlertRead,
    AlertRuleCreate,
    AlertRuleRead,
    AlertRuleUpdate,
    AlertSeverityLiteral,
    AlertStatusLiteral,
    AlertSummaryResponse,
)
from app.modules.audit import service as audit_service
from app.modules.auth.models import User
from app.modules.pricing.cost import format_usd

logger = structlog.get_logger()


class AlertError(Exception):
    """Base domain exception for alert operations."""


class AlertRuleNotFoundError(AlertError):
    """Raised when an alert rule does not exist in the caller's workspace."""


class AlertNotFoundError(AlertError):
    """Raised when an alert incident does not exist in the caller's workspace."""


def _to_rule_read(rule: AlertRule) -> AlertRuleRead:
    return AlertRuleRead(
        id=rule.id,
        workspace_id=rule.workspace_id,
        name=rule.name,
        metric=cast(AlertMetricLiteral, rule.metric),
        comparator=cast(AlertComparatorLiteral, rule.comparator),
        threshold=format_usd(rule.threshold),
        window_minutes=rule.window_minutes,
        scope_provider=rule.scope_provider,
        scope_model=rule.scope_model,
        severity=cast(AlertSeverityLiteral, rule.severity),
        is_enabled=rule.is_enabled,
        created_by_user_id=rule.created_by_user_id,
        created_at=rule.created_at,
        updated_at=rule.updated_at,
    )


def _to_alert_read(alert: Alert, rule: AlertRule) -> AlertRead:
    return AlertRead(
        id=alert.id,
        workspace_id=alert.workspace_id,
        rule_id=alert.rule_id,
        rule_name=rule.name,
        metric=cast(AlertMetricLiteral, rule.metric),
        comparator=cast(AlertComparatorLiteral, rule.comparator),
        threshold=format_usd(rule.threshold),
        dedupe_key=alert.dedupe_key,
        status=cast(AlertStatusLiteral, alert.status),
        severity=cast(AlertSeverityLiteral, alert.severity),
        summary=alert.summary,
        observed_value=format_usd(alert.observed_value)
        if alert.observed_value is not None
        else None,
        fired_at=alert.fired_at,
        resolved_at=alert.resolved_at,
        acknowledged_at=alert.acknowledged_at,
        acknowledged_by_user_id=alert.acknowledged_by_user_id,
    )


def list_alert_rules(db: Session, *, workspace_id: uuid.UUID) -> list[AlertRuleRead]:
    """List workspace alert rules ordered newest first."""
    repo = AlertRepository(db, workspace_id)
    return [_to_rule_read(rule) for rule in repo.list_rules()]


def create_alert_rule(
    db: Session,
    *,
    actor_user: User,
    payload: AlertRuleCreate,
) -> AlertRuleRead:
    """Create a workspace alert rule and write an audit entry."""
    rule = AlertRule(
        workspace_id=actor_user.workspace_id,
        name=payload.name,
        metric=payload.metric,
        comparator=payload.comparator,
        threshold=payload.threshold,
        window_minutes=payload.window_minutes,
        scope_provider=payload.scope_provider,
        scope_model=payload.scope_model,
        severity=payload.severity,
        is_enabled=payload.is_enabled,
        created_by_user_id=actor_user.id,
    )
    db.add(rule)
    db.flush()

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="alert_rule.create",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="alert_rule",
        target_id=str(rule.id),
        details={
            "metric": rule.metric,
            "comparator": rule.comparator,
            "severity": rule.severity,
            "window_minutes": rule.window_minutes,
        },
    )
    db.commit()
    db.refresh(rule)
    return _to_rule_read(rule)


def update_alert_rule(
    db: Session,
    *,
    actor_user: User,
    rule_id: uuid.UUID,
    payload: AlertRuleUpdate,
) -> AlertRuleRead:
    """Update a workspace alert rule (returns 404 across tenants)."""
    repo = AlertRepository(db, actor_user.workspace_id)
    rule = repo.get_rule(rule_id, for_update=True)
    if rule is None:
        raise AlertRuleNotFoundError("Alert rule not found")

    if "name" in payload.model_fields_set and payload.name is not None:
        rule.name = payload.name
    if "metric" in payload.model_fields_set and payload.metric is not None:
        rule.metric = payload.metric
    if "comparator" in payload.model_fields_set and payload.comparator is not None:
        rule.comparator = payload.comparator
    if "threshold" in payload.model_fields_set and payload.threshold is not None:
        rule.threshold = payload.threshold
    if "window_minutes" in payload.model_fields_set and payload.window_minutes is not None:
        rule.window_minutes = payload.window_minutes
    if "scope_provider" in payload.model_fields_set:
        rule.scope_provider = payload.scope_provider
    if "scope_model" in payload.model_fields_set:
        rule.scope_model = payload.scope_model
    if "severity" in payload.model_fields_set and payload.severity is not None:
        rule.severity = payload.severity
    if "is_enabled" in payload.model_fields_set and payload.is_enabled is not None:
        rule.is_enabled = payload.is_enabled

    db.flush()
    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="alert_rule.update",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="alert_rule",
        target_id=str(rule.id),
        details={"updated_fields": sorted(payload.model_fields_set)},
    )
    db.commit()
    db.refresh(rule)
    return _to_rule_read(rule)


def delete_alert_rule(
    db: Session,
    *,
    actor_user: User,
    rule_id: uuid.UUID,
) -> None:
    """Delete a workspace alert rule and cascade its alerts (404 across tenants)."""
    repo = AlertRepository(db, actor_user.workspace_id)
    rule = repo.get_rule(rule_id, for_update=True)
    if rule is None:
        raise AlertRuleNotFoundError("Alert rule not found")

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="alert_rule.delete",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="alert_rule",
        target_id=str(rule.id),
        details={"metric": rule.metric},
    )
    db.delete(rule)
    db.commit()


def evaluate_workspace_alerts(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    actor_user: User | None = None,
    now: datetime | None = None,
    record_audit: bool = False,
) -> AlertEvaluateResponse:
    """Evaluate all enabled alert rules for a workspace with deduplication and auto-resolve."""
    resolved_now = now or datetime.now(UTC)
    repo = AlertRepository(db, workspace_id)
    rules = list(repo.list_enabled_rules())

    fired = 0
    kept_firing = 0
    resolved = 0
    noop = 0

    for rule in rules:
        observed = repo.compute_metric_value(rule, now=resolved_now)
        breached = compare_threshold(observed, rule.comparator, rule.threshold)
        dedupe_key = build_dedupe_key(
            rule_id=rule.id,
            scope_provider=rule.scope_provider,
            scope_model=rule.scope_model,
        )
        active_alert = repo.get_active_firing_alert(dedupe_key, for_update=True)
        transition = decide_alert_transition(
            breached=breached,
            existing_firing=active_alert is not None,
        )
        formatted_threshold = format_usd(rule.threshold)
        formatted_observed = format_usd(observed)
        summary = format_alert_summary(
            rule_name=rule.name,
            metric=rule.metric,
            comparator=rule.comparator,
            observed=observed,
            threshold=rule.threshold,
        )

        if transition == "fire":
            new_alert = Alert(
                workspace_id=workspace_id,
                rule_id=rule.id,
                dedupe_key=dedupe_key,
                status="firing",
                severity=rule.severity,
                summary=summary,
                observed_value=observed,
                fired_at=resolved_now,
            )
            db.add(new_alert)
            fired += 1
            logger.info(
                "alert_fired",
                workspace_id=str(workspace_id),
                rule_id=str(rule.id),
                metric=rule.metric,
                observed=formatted_observed,
                threshold=formatted_threshold,
            )
        elif transition == "keep_firing" and active_alert is not None:
            active_alert.observed_value = observed
            active_alert.severity = rule.severity
            active_alert.summary = summary
            kept_firing += 1
        elif transition == "resolve" and active_alert is not None:
            active_alert.status = "resolved"
            active_alert.resolved_at = resolved_now
            active_alert.observed_value = observed
            resolved += 1
            logger.info(
                "alert_resolved",
                workspace_id=str(workspace_id),
                rule_id=str(rule.id),
                metric=rule.metric,
                observed=formatted_observed,
            )
        else:
            noop += 1
        record_alert_evaluation(result=transition)

    if record_audit and actor_user is not None:
        audit_service.record(
            db,
            workspace_id=workspace_id,
            action="alert.evaluate",
            actor_type="user",
            actor_user_id=actor_user.id,
            target_type="workspace",
            target_id=str(workspace_id),
            details={
                "evaluated_rules": len(rules),
                "fired": fired,
                "kept_firing": kept_firing,
                "resolved": resolved,
            },
        )

    db.commit()
    return AlertEvaluateResponse(
        evaluated_rules=len(rules),
        fired=fired,
        kept_firing=kept_firing,
        resolved=resolved,
        noop=noop,
    )


def list_alerts(
    db: Session,
    *,
    workspace_id: uuid.UUID,
    status: str | None = None,
    severity: str | None = None,
    limit: int = 100,
) -> list[AlertRead]:
    """List workspace alert incidents with optional status and severity filters."""
    repo = AlertRepository(db, workspace_id)
    rows = repo.list_alerts(status=status, severity=severity, limit=limit)
    return [_to_alert_read(alert, rule) for alert, rule in rows]


def acknowledge_alert(
    db: Session,
    *,
    actor_user: User,
    alert_id: uuid.UUID,
) -> AlertRead:
    """Mark a workspace alert incident as acknowledged and record an audit log."""
    repo = AlertRepository(db, actor_user.workspace_id)
    row = repo.get_alert_with_rule(alert_id, for_update=True)
    if row is None:
        raise AlertNotFoundError("Alert not found")

    alert, rule = row
    if alert.acknowledged_at is None:
        alert.acknowledged_at = datetime.now(UTC)
        alert.acknowledged_by_user_id = actor_user.id

    audit_service.record(
        db,
        workspace_id=actor_user.workspace_id,
        action="alert.acknowledge",
        actor_type="user",
        actor_user_id=actor_user.id,
        target_type="alert",
        target_id=str(alert.id),
        details={"rule_id": str(alert.rule_id), "status": alert.status},
    )
    db.commit()
    db.refresh(alert)
    return _to_alert_read(alert, rule)


def get_alert_summary(db: Session, *, workspace_id: uuid.UUID) -> AlertSummaryResponse:
    """Return active alert summary counts for the workspace notification bell."""
    repo = AlertRepository(db, workspace_id)
    firing, unacknowledged_firing, critical_firing = repo.get_summary_counts()
    return AlertSummaryResponse(
        firing_count=firing,
        unacknowledged_firing_count=unacknowledged_firing,
        critical_firing_count=critical_firing,
    )
