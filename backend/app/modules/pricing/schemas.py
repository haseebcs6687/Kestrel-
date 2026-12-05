"""Pydantic request and response schemas for pricing rules, unpriced models, and backfill."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.pricing.cost import format_usd


def _coerce_usd_string(value: object) -> str | None:
    """Normalize Decimal or numeric string USD fields into plain 8-decimal strings."""
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError("USD amount must not be boolean")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("USD amount must be finite")
        return format_usd(value)
    if isinstance(value, (int, str)):
        parsed = Decimal(str(value))
        if not parsed.is_finite():
            raise ValueError("USD amount must be finite")
        return format_usd(parsed)
    raise ValueError("Unsupported USD amount type")


class PriceCreate(BaseModel):
    """Payload for creating a workspace-scoped model pricing rule."""

    model_config = ConfigDict(extra="forbid")

    provider: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9][a-z0-9._-]*$")
    model: str = Field(min_length=1, max_length=128)
    input_per_1m_usd: Decimal = Field(
        ge=Decimal("0"),
        max_digits=18,
        decimal_places=8,
        allow_inf_nan=False,
    )
    output_per_1m_usd: Decimal = Field(
        ge=Decimal("0"),
        max_digits=18,
        decimal_places=8,
        allow_inf_nan=False,
    )
    source_url: str = Field(min_length=1, max_length=2048)
    effective_from: date

    @field_validator("model", mode="before")
    @classmethod
    def validate_model_name(cls, v: object) -> object:
        """Strip outer whitespace and forbid control characters in model names."""
        if isinstance(v, str):
            stripped = v.strip()
            if any(ord(ch) < 32 or ord(ch) == 127 for ch in stripped):
                raise ValueError("model must not contain control characters")
            return stripped
        return v

    @field_validator("source_url", mode="before")
    @classmethod
    def validate_source_url(cls, v: object) -> object:
        """Ensure source_url is an http/https URL without control characters."""
        if isinstance(v, str):
            stripped = v.strip()
            if any(ord(ch) < 32 or ord(ch) == 127 for ch in stripped):
                raise ValueError("source_url must not contain control characters")
            parts = urlsplit(stripped)
            if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
                raise ValueError("source_url must be a valid http or https URL")
            return stripped
        return v


class PriceRead(BaseModel):
    """Public representation of a pricing rule with plain decimal USD strings."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    provider: str
    model: str
    input_per_1m_usd: str
    output_per_1m_usd: str
    source_url: str
    effective_from: date
    created_by_user_id: uuid.UUID | None
    created_at: datetime

    @field_validator("input_per_1m_usd", "output_per_1m_usd", mode="before")
    @classmethod
    def format_money_fields(cls, v: object) -> str:
        """Serialize money fields as plain 8-decimal strings without exponent."""
        formatted = _coerce_usd_string(v)
        if formatted is None:
            raise ValueError("Price rate cannot be null")
        return formatted


class UnpricedModelItem(BaseModel):
    """Aggregated usage stats for a (provider, model) pair with cost_basis='none'."""

    provider: str
    model: str
    event_count: int
    first_seen_at: datetime
    last_seen_at: datetime


class BackfillRequest(BaseModel):
    """Optional filter scope for cost backfill operations."""

    model_config = ConfigDict(extra="forbid")

    provider: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        pattern=r"^[a-z0-9][a-z0-9._-]*$",
    )
    model: str | None = Field(default=None, min_length=1, max_length=128)
    from_date: date | None = None
    to_date: date | None = None

    @field_validator("model", mode="before")
    @classmethod
    def strip_model_filter(cls, v: object) -> object:
        """Strip outer whitespace and reject control characters in model filter."""
        if isinstance(v, str):
            stripped = v.strip()
            if any(ord(ch) < 32 or ord(ch) == 127 for ch in stripped):
                raise ValueError("model must not contain control characters")
            return stripped
        return v

    @model_validator(mode="after")
    def validate_date_range(self) -> "BackfillRequest":
        """Ensure from_date does not follow to_date when both are provided."""
        if self.from_date is not None and self.to_date is not None:
            if self.from_date > self.to_date:
                raise ValueError("from_date must not be greater than to_date")
        return self


class BackfillResponse(BaseModel):
    """Summary counts returned by a pricing backfill run."""

    updated: int
    skipped: int
    more_available: bool
