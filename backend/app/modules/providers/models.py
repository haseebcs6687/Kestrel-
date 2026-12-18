"""SQLAlchemy ORM models for workspace provider connections and health check history."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.modules.workspaces.models import Workspace

if TYPE_CHECKING:
    from app.modules.auth.models import User

PROVIDER_TYPES: tuple[str, ...] = ("openai_compatible", "gemini", "ollama")
PROVIDER_HEALTH_STATUSES: tuple[str, ...] = ("healthy", "degraded", "unhealthy")


class ProviderConnection(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Workspace-scoped upstream LLM provider configuration with Fernet-encrypted API key."""

    __tablename__ = "provider_connections"
    __table_args__ = (
        CheckConstraint(
            "provider_type IN ('openai_compatible', 'gemini', 'ollama')",
            name="provider_type_valid",
        ),
        CheckConstraint(
            "base_url IS NULL OR char_length(base_url) <= 2048",
            name="base_url_max_length",
        ),
        UniqueConstraint("workspace_id", "name", name="uq_provider_connections_workspace_name"),
        Index("ix_provider_connections_workspace_enabled", "workspace_id", "is_enabled"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    provider_type: Mapped[str] = mapped_column(String(32), nullable=False)
    base_url: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    default_model: Mapped[str | None] = mapped_column(String(128), nullable=True, default=None)
    encrypted_api_key: Mapped[bytes | None] = mapped_column(
        LargeBinary, nullable=True, default=None
    )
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
    health_checks: Mapped[list["ProviderHealthCheck"]] = relationship(
        back_populates="provider_connection",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @property
    def has_api_key(self) -> bool:
        """Return whether an encrypted API key is stored without leaking secrets."""
        return self.encrypted_api_key is not None


class ProviderHealthCheck(Base, UUIDPrimaryKeyMixin):
    """Point-in-time probe result for a workspace provider connection."""

    __tablename__ = "provider_health_checks"
    __table_args__ = (
        CheckConstraint(
            "status IN ('healthy', 'degraded', 'unhealthy')",
            name="status_valid",
        ),
        CheckConstraint(
            "latency_ms IS NULL OR latency_ms >= 0",
            name="latency_ms_non_negative",
        ),
        Index(
            "ix_provider_health_checks_connection_checked_at",
            "provider_connection_id",
            text("checked_at DESC"),
        ),
        Index(
            "ix_provider_health_checks_workspace_checked_at",
            "workspace_id",
            text("checked_at DESC"),
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    provider_connection_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("provider_connections.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    error_type: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    checked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=text("now()"),
        nullable=False,
    )

    workspace: Mapped[Workspace] = relationship()
    provider_connection: Mapped[ProviderConnection] = relationship(back_populates="health_checks")
