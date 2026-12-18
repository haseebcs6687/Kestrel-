"""Workspace-scoped repository for alert rules, alert incidents, and metric observations."""

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.core.tenancy import WorkspaceScopedRepository
from app.modules.alerts.models import Alert, AlertRule
from app.modules.providers.models import ProviderConnection, ProviderHealthCheck
from app.modules.usage.models import UsageEvent

_ZERO_DECIMAL = Decimal("0.00000000")
_QUANT_8 = Decimal("0.00000001")


def _quantize_8(value: Decimal) -> Decimal:
    return value.quantize(_QUANT_8, rounding=ROUND_HALF_UP)


class AlertRepository(WorkspaceScopedRepository):
    """Tenant-isolated data access for alert rules, incidents, and evaluation metrics."""

    def __init__(self, session: Session, workspace_id: uuid.UUID) -> None:
        super().__init__(session=session, workspace_id=workspace_id)

    def list_rules(self) -> Sequence[AlertRule]:
        """List all alert rules for the workspace ordered newest first."""
        stmt = self.scope(select(AlertRule), AlertRule).order_by(
            AlertRule.created_at.desc(),
            AlertRule.id.desc(),
        )
        return self.session.scalars(stmt).all()

    def list_enabled_rules(self) -> Sequence[AlertRule]:
        """List enabled alert rules for evaluation ordered deterministically."""
        stmt = (
            self.scope(select(AlertRule), AlertRule)
            .where(AlertRule.is_enabled.is_(True))
            .order_by(AlertRule.created_at.asc(), AlertRule.id.asc())
        )
        return self.session.scalars(stmt).all()

    def get_rule(self, rule_id: uuid.UUID, *, for_update: bool = False) -> AlertRule | None:
        """Fetch a workspace-scoped alert rule by ID."""
        stmt = self.scope(select(AlertRule), AlertRule).where(AlertRule.id == rule_id)
        if for_update:
            stmt = stmt.with_for_update()
        return self.session.scalars(stmt).one_or_none()

    def list_alerts(
        self,
        *,
        status: str | None = None,
        severity: str | None = None,
        limit: int = 100,
    ) -> Sequence[tuple[Alert, AlertRule]]:
        """List workspace alert incidents joined with their rule metadata."""
        stmt = (
            select(Alert, AlertRule)
            .join(AlertRule, AlertRule.id == Alert.rule_id)
            .where(Alert.workspace_id == self.workspace_id)
            .where(AlertRule.workspace_id == self.workspace_id)
        )
        if status is not None:
            stmt = stmt.where(Alert.status == status)
        if severity is not None:
            stmt = stmt.where(Alert.severity == severity)
        stmt = stmt.order_by(
            case((Alert.status == "firing", 0), else_=1).asc(),
            Alert.fired_at.desc(),
            Alert.id.desc(),
        ).limit(limit)
        return self.session.execute(stmt).all()  # type: ignore[return-value]

    def get_alert_with_rule(
        self, alert_id: uuid.UUID, *, for_update: bool = False
    ) -> tuple[Alert, AlertRule] | None:
        """Fetch a single workspace alert incident alongside its rule metadata."""
        stmt = (
            select(Alert, AlertRule)
            .join(AlertRule, AlertRule.id == Alert.rule_id)
            .where(Alert.workspace_id == self.workspace_id)
            .where(AlertRule.workspace_id == self.workspace_id)
            .where(Alert.id == alert_id)
        )
        if for_update:
            stmt = stmt.with_for_update(of=Alert)
        return self.session.execute(stmt).one_or_none()  # type: ignore[return-value]

    def get_active_firing_alert(self, dedupe_key: str, *, for_update: bool = False) -> Alert | None:
        """Return the currently firing alert for a rule dedupe key, if any."""
        stmt = (
            self.scope(select(Alert), Alert)
            .where(Alert.dedupe_key == dedupe_key)
            .where(Alert.status == "firing")
        )
        if for_update:
            stmt = stmt.with_for_update()
        return self.session.scalars(stmt).one_or_none()

    def get_summary_counts(self) -> tuple[int, int, int]:
        """Return (firing_count, unacknowledged_firing_count, critical_firing_count)."""
        stmt = select(
            func.count(Alert.id).filter(Alert.status == "firing"),
            func.count(Alert.id).filter(Alert.status == "firing", Alert.acknowledged_at.is_(None)),
            func.count(Alert.id).filter(Alert.status == "firing", Alert.severity == "critical"),
        ).where(Alert.workspace_id == self.workspace_id)
        row = self.session.execute(stmt).one()
        return int(row[0] or 0), int(row[1] or 0), int(row[2] or 0)

    def _apply_usage_scope(self, stmt, rule: AlertRule):
        if rule.scope_provider is not None:
            stmt = stmt.where(UsageEvent.provider == rule.scope_provider)
        if rule.scope_model is not None:
            stmt = stmt.where(UsageEvent.model == rule.scope_model)
        return stmt

    def compute_metric_value(self, rule: AlertRule, *, now: datetime) -> Decimal:
        """Evaluate the current numeric metric value over the rule's lookback window."""
        window_start = now - timedelta(minutes=rule.window_minutes)

        if rule.metric == "error_rate":
            stmt = select(
                func.count(UsageEvent.id),
                func.count(UsageEvent.id).filter(UsageEvent.status == "error"),
            ).where(
                UsageEvent.workspace_id == self.workspace_id,
                UsageEvent.occurred_at >= window_start,
                UsageEvent.occurred_at <= now,
            )
            stmt = self._apply_usage_scope(stmt, rule)
            total_count, error_count = self.session.execute(stmt).one()
            if not total_count:
                return _ZERO_DECIMAL
            return _quantize_8(Decimal(int(error_count)) / Decimal(int(total_count)))

        if rule.metric == "latency_p95_ms":
            stmt = select(func.percentile_cont(0.95).within_group(UsageEvent.latency_ms)).where(
                UsageEvent.workspace_id == self.workspace_id,
                UsageEvent.status == "success",
                UsageEvent.occurred_at >= window_start,
                UsageEvent.occurred_at <= now,
            )
            stmt = self._apply_usage_scope(stmt, rule)
            raw_p95 = self.session.execute(stmt).scalar_one_or_none()
            if raw_p95 is None:
                return _ZERO_DECIMAL
            return _quantize_8(Decimal(str(raw_p95)))

        if rule.metric == "cost_usd_daily":
            stmt = select(func.coalesce(func.sum(UsageEvent.estimated_cost_usd), 0)).where(
                UsageEvent.workspace_id == self.workspace_id,
                UsageEvent.occurred_at >= window_start,
                UsageEvent.occurred_at <= now,
            )
            stmt = self._apply_usage_scope(stmt, rule)
            raw_cost = self.session.execute(stmt).scalar_one()
            return _quantize_8(Decimal(str(raw_cost)))

        if rule.metric == "provider_unhealthy":
            ranked = (
                select(
                    ProviderHealthCheck.provider_connection_id.label("conn_id"),
                    ProviderHealthCheck.status.label("status"),
                    func.row_number()
                    .over(
                        partition_by=ProviderHealthCheck.provider_connection_id,
                        order_by=(
                            ProviderHealthCheck.checked_at.desc(),
                            ProviderHealthCheck.id.desc(),
                        ),
                    )
                    .label("rn"),
                )
                .where(
                    ProviderHealthCheck.workspace_id == self.workspace_id,
                    ProviderHealthCheck.checked_at >= window_start,
                    ProviderHealthCheck.checked_at <= now,
                )
                .subquery()
            )
            latest = select(ranked).where(ranked.c.rn == 1).subquery()
            stmt = (
                select(func.count(ProviderConnection.id))
                .join(latest, latest.c.conn_id == ProviderConnection.id)
                .where(
                    ProviderConnection.workspace_id == self.workspace_id,
                    ProviderConnection.is_enabled.is_(True),
                    latest.c.status == "unhealthy",
                )
            )
            if rule.scope_provider is not None:
                stmt = stmt.where(
                    or_(
                        ProviderConnection.provider_type == rule.scope_provider,
                        ProviderConnection.name == rule.scope_provider,
                    )
                )
            if rule.scope_model is not None:
                stmt = stmt.where(ProviderConnection.default_model == rule.scope_model)
            unhealthy_count = self.session.execute(stmt).scalar_one() or 0
            return _quantize_8(Decimal(int(unhealthy_count)))

        raise ValueError(f"Unsupported alert metric: {rule.metric}")
