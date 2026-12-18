"""SQLAlchemy ORM models for alert rules and deduplicated alert incidents."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.modules.workspaces.models import Workspace

if TYPE_CHECKING:
    from app.modules.auth.models import User

ALERT_METRICS: tuple[str, ...] = (
    "error_rate",
    "latency_p95_ms",
    "cost_usd_daily",
    "provider_unhealthy",
)
ALERT_COMPARATORS: tuple[str, ...] = ("gt", "gte", "eq")
ALERT_SEVERITIES: tuple[str, ...] = ("info", "warning", "critical")
ALERT_STATUSES: tuple[str, ...] = ("firing", "resolved")


class AlertRule(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Workspace-scoped threshold rule evaluated periodically and on demand."""

    __tablename__ = "alert_rules"
    __table_args__ = (
        CheckConstraint(
            "metric IN ('error_rate', 'latency_p95_ms', 'cost_usd_daily', 'provider_unhealthy')",
            name="metric_valid",
        ),
        CheckConstraint("comparator IN ('gt', 'gte', 'eq')", name="comparator_valid"),
        CheckConstraint("threshold >= 0", name="threshold_non_negative"),
        CheckConstraint("window_minutes > 0", name="window_minutes_positive"),
        CheckConstraint("severity IN ('info', 'warning', 'critical')", name="severity_valid"),
        Index("ix_alert_rules_workspace_enabled", "workspace_id", "is_enabled"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    metric: Mapped[str] = mapped_column(String(32), nullable=False)
    comparator: Mapped[str] = mapped_column(String(8), nullable=False)
    threshold: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    window_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    scope_provider: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    scope_model: Mapped[str | None] = mapped_column(String(128), nullable=True, default=None)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    is_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )

    workspace: Mapped[Workspace] = relationship()
    created_by: Mapped["User | None"] = relationship("User", foreign_keys=[created_by_user_id])
    alerts: Mapped[list["Alert"]] = relationship(
        back_populates="rule",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Alert(Base, UUIDPrimaryKeyMixin):
    """Deduplicated alert incident tied to a workspace AlertRule."""

    __tablename__ = "alerts"
    __table_args__ = (
        CheckConstraint("status IN ('firing', 'resolved')", name="status_valid"),
        CheckConstraint("severity IN ('info', 'warning', 'critical')", name="severity_valid"),
        Index(
            "uq_alerts_workspace_dedupe_firing",
            "workspace_id",
            "dedupe_key",
            unique=True,
            postgresql_where=text("status = 'firing'"),
        ),
        Index("ix_alerts_workspace_fired_at", "workspace_id", text("fired_at DESC")),
        Index("ix_alerts_rule_id_status", "rule_id", "status"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    rule_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("alert_rules.id", ondelete="CASCADE"),
        nullable=False,
    )
    dedupe_key: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    observed_value: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 8), nullable=True, default=None
    )
    fired_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=text("now()"),
        nullable=False,
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    acknowledged_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    acknowledged_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )

    workspace: Mapped[Workspace] = relationship()
    rule: Mapped[AlertRule] = relationship(back_populates="alerts")
    acknowledged_by: Mapped["User | None"] = relationship(
        "User", foreign_keys=[acknowledged_by_user_id]
    )
