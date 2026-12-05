"""SQLAlchemy ORM model for workspace-scoped model token pricing rules."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.base import Base, UUIDPrimaryKeyMixin
from app.modules.auth.models import User
from app.modules.workspaces.models import Workspace


class ModelPrice(Base, UUIDPrimaryKeyMixin):
    """Effective token pricing rates per 1M tokens scoped to a workspace."""

    __tablename__ = "model_prices"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "provider",
            "model",
            "effective_from",
            name="uq_model_prices_workspace_provider_model_effective_from",
        ),
        CheckConstraint("input_per_1m_usd >= 0", name="input_per_1m_usd_non_negative"),
        CheckConstraint("output_per_1m_usd >= 0", name="output_per_1m_usd_non_negative"),
        CheckConstraint("char_length(source_url) <= 2048", name="source_url_max_length"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    provider: Mapped[str] = mapped_column(String(64), nullable=False)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    input_per_1m_usd: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    output_per_1m_usd: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    effective_from: Mapped[date] = mapped_column(Date, nullable=False)
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=text("now()"),
        nullable=False,
    )

    workspace: Mapped[Workspace] = relationship()
    created_by_user: Mapped[User | None] = relationship()
