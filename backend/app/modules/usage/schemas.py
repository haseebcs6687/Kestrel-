"""Pydantic response schemas for workspace usage event feeds."""

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict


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
    estimated_cost_usd: Decimal | None
    cost_basis: str
