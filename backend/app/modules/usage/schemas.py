"""Pydantic response schemas for workspace usage event feeds."""

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, field_validator

from app.modules.pricing.cost import format_usd


def _coerce_optional_usd(value: object) -> str | None:
    """Serialize optional Decimal or string USD amounts as plain 8-decimal strings."""
    if value is None:
        return None
    if isinstance(value, Decimal):
        return format_usd(value)
    if isinstance(value, str):
        return format_usd(Decimal(value))
    raise TypeError(f"Unsupported USD field type: {type(value).__name__}")


class UsageEventRead(BaseModel):
    """Public usage event feed representation omitting internal workspace_id."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    occurred_at: datetime
    received_at: datetime
    app_name: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    total_tokens: int
    token_source: str
    latency_ms: int
    status: str
    error_type: str | None
    input_price_per_1m_usd: str | None = None
    output_price_per_1m_usd: str | None = None
    estimated_cost_usd: str | None = None
    cost_basis: str

    @field_validator(
        "input_price_per_1m_usd",
        "output_price_per_1m_usd",
        "estimated_cost_usd",
        mode="before",
    )
    @classmethod
    def serialize_usd_fields(cls, value: object) -> str | None:
        """Ensure USD snapshot and cost amounts serialize as plain decimal strings."""
        return _coerce_optional_usd(value)
