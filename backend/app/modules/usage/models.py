"""SQLAlchemy model for LLM telemetry usage events."""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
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
from sqlalchemy.schema import Identity

from app.core.base import Base
from app.modules.workspaces.models import Workspace


class UsageEvent(Base):
    """Granular append-only LLM telemetry invocation event (ADR-008, ADR-033)."""

    __tablename__ = "usage_events"
    __table_args__ = (
        CheckConstraint("input_tokens >= 0", name="input_tokens_non_negative"),
        CheckConstraint("output_tokens >= 0", name="output_tokens_non_negative"),
        CheckConstraint("total_tokens >= 0", name="total_tokens_non_negative"),
        CheckConstraint(
            "token_source IN ('measured', 'estimated')",
            name="token_source_valid",
        ),
        CheckConstraint("latency_ms >= 0", name="latency_ms_non_negative"),
        CheckConstraint("status IN ('success', 'error')", name="status_valid"),
        CheckConstraint(
            "status = 'error' OR error_type IS NULL",
            name="error_type_requires_error_status",
        ),
        CheckConstraint("cost_basis IN ('list_price', 'none')", name="cost_basis_valid"),
        Index(
            "ix_usage_events_workspace_id_occurred_at",
            "workspace_id",
            text("occurred_at DESC"),
        ),
        Index(
            "ix_usage_events_workspace_id_provider_occurred_at",
            "workspace_id",
            "provider",
            text("occurred_at DESC"),
        ),
        Index(
            "ix_usage_events_workspace_id_model_occurred_at",
            "workspace_id",
            "model",
            text("occurred_at DESC"),
        ),
        Index(
            "ix_usage_events_workspace_id_app_name_occurred_at",
            "workspace_id",
            "app_name",
            text("occurred_at DESC"),
        ),
        Index(
            "uq_usage_events_workspace_id_idempotency_key",
            "workspace_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    idempotency_key: Mapped[str | None] = mapped_column(
        String(128),
        nullable=True,
        default=None,
    )
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=text("now()"),
        nullable=False,
    )
    app_name: Mapped[str] = mapped_column(String(120), nullable=False)
    provider: Mapped[str] = mapped_column(String(64), nullable=False)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False)
    total_tokens: Mapped[int] = mapped_column(Integer, nullable=False)
    token_source: Mapped[str] = mapped_column(String(16), nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    error_type: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        default=None,
    )
    input_price_per_1m_usd: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 8),
        nullable=True,
        default=None,
    )
    output_price_per_1m_usd: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 8),
        nullable=True,
        default=None,
    )
    estimated_cost_usd: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 8),
        nullable=True,
        default=None,
    )
    cost_basis: Mapped[str] = mapped_column(
        String(16),
        server_default=text("'none'"),
        nullable=False,
    )

    workspace: Mapped[Workspace] = relationship()
