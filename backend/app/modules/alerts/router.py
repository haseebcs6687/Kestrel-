"""Workspace alert rules, incidents, evaluation, and summary HTTP endpoints."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.modules.alerts.schemas import (
    AlertEvaluateResponse,
    AlertRead,
    AlertRuleCreate,
    AlertRuleRead,
    AlertRuleUpdate,
    AlertSeverityLiteral,
    AlertStatusLiteral,
    AlertSummaryResponse,
)
from app.modules.alerts.service import (
    acknowledge_alert,
    create_alert_rule,
    delete_alert_rule,
    evaluate_workspace_alerts,
    get_alert_summary,
    list_alert_rules,
    list_alerts,
    update_alert_rule,
)
from app.modules.auth.dependencies import AdminUser, CurrentUser

router = APIRouter(prefix="/alerts", tags=["alerts"])


@router.get(
    "/rules",
    response_model=list[AlertRuleRead],
    status_code=status.HTTP_200_OK,
    summary="List workspace alert rules",
)
def read_alert_rules(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
) -> list[AlertRuleRead]:
    """List alert rules configured in the caller's workspace."""
    return list_alert_rules(db, workspace_id=current_user.workspace_id)


@router.post(
    "/rules",
    response_model=AlertRuleRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a workspace alert rule (Admin only)",
)
def create_rule(
    payload: AlertRuleCreate,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> AlertRuleRead:
    """Create a threshold alert rule for the caller's workspace."""
    return create_alert_rule(db, actor_user=admin_user, payload=payload)


@router.patch(
    "/rules/{rule_id}",
    response_model=AlertRuleRead,
    status_code=status.HTTP_200_OK,
    summary="Update a workspace alert rule (Admin only)",
)
def update_rule(
    rule_id: uuid.UUID,
    payload: AlertRuleUpdate,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> AlertRuleRead:
    """Update rule configuration or enabled toggle (404 across tenants)."""
    return update_alert_rule(
        db,
        actor_user=admin_user,
        rule_id=rule_id,
        payload=payload,
    )


@router.delete(
    "/rules/{rule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a workspace alert rule (Admin only)",
)
def delete_rule(
    rule_id: uuid.UUID,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    """Delete a workspace alert rule and cascade its alert history."""
    delete_alert_rule(db, actor_user=admin_user, rule_id=rule_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/summary",
    response_model=AlertSummaryResponse,
    status_code=status.HTTP_200_OK,
    summary="Get firing and unacknowledged alert counts",
)
def read_alert_summary(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
) -> AlertSummaryResponse:
    """Return lightweight alert counts for the topbar notification bell."""
    return get_alert_summary(db, workspace_id=current_user.workspace_id)


@router.post(
    "/evaluate",
    response_model=AlertEvaluateResponse,
    status_code=status.HTTP_200_OK,
    summary="Evaluate all enabled workspace alert rules on demand (Admin only)",
)
def trigger_alert_evaluation(
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> AlertEvaluateResponse:
    """Run one deterministic alert evaluation pass for the caller's workspace."""
    return evaluate_workspace_alerts(
        db,
        workspace_id=admin_user.workspace_id,
        actor_user=admin_user,
        record_audit=True,
    )


@router.get(
    "",
    response_model=list[AlertRead],
    status_code=status.HTTP_200_OK,
    summary="List workspace alerts with optional status and severity filters",
)
def read_alerts(
    current_user: CurrentUser,
    db: Annotated[Session, Depends(get_db)],
    alert_status: Annotated[AlertStatusLiteral | None, Query(alias="status")] = None,
    severity: AlertSeverityLiteral | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> list[AlertRead]:
    """List alert incidents for the caller's workspace."""
    return list_alerts(
        db,
        workspace_id=current_user.workspace_id,
        status=alert_status,
        severity=severity,
        limit=limit,
    )


@router.post(
    "/{alert_id}/acknowledge",
    response_model=AlertRead,
    status_code=status.HTTP_200_OK,
    summary="Acknowledge a workspace alert incident (Admin only)",
)
def acknowledge_workspace_alert(
    alert_id: uuid.UUID,
    admin_user: AdminUser,
    db: Annotated[Session, Depends(get_db)],
) -> AlertRead:
    """Acknowledge an alert incident in the caller's workspace."""
    return acknowledge_alert(db, actor_user=admin_user, alert_id=alert_id)
