"""Pydantic schemas for telemetry ingestion (ADR-008, ADR-033)."""

from datetime import UTC, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_FUTURE_OFFSET = timedelta(minutes=5)
MAX_PAST_AGE = timedelta(days=30)
MAX_TOKENS = 10_000_000
MAX_LATENCY_MS = 3_600_000


class IngestEventRequest(BaseModel):
    """Strict telemetry payload forbidding prompt/response fields and unknown attributes."""

    model_config = ConfigDict(extra="forbid")

    occurred_at: datetime
    app_name: str = Field(min_length=1, max_length=120)
    provider: str = Field(min_length=1, max_length=64, pattern=r"^[a-z0-9][a-z0-9._-]*$")
    model: str = Field(min_length=1, max_length=128)
    input_tokens: int = Field(ge=0, le=MAX_TOKENS)
    output_tokens: int = Field(ge=0, le=MAX_TOKENS)
    total_tokens: int | None = Field(default=None, ge=0, le=MAX_TOKENS * 2)
    token_source: Literal["measured", "estimated"]
    latency_ms: int = Field(ge=0, le=MAX_LATENCY_MS)
    status: Literal["success", "error"]
    error_type: str | None = Field(default=None, pattern=r"^[A-Za-z0-9._-]{1,64}$")
    idempotency_key: str | None = Field(
        default=None,
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9._:-]+$",
    )

    @field_validator("app_name", mode="before")
    @classmethod
    def strip_app_name(cls, v: object) -> object:
        """Strip outer whitespace from app_name prior to length validation."""
        if isinstance(v, str):
            return v.strip()
        return v

    @field_validator("model", mode="before")
    @classmethod
    def strip_and_check_model(cls, v: object) -> object:
        """Strip outer whitespace and forbid control characters in model identifiers."""
        if isinstance(v, str):
            stripped = v.strip()
            if any(ord(ch) < 32 or ord(ch) == 127 for ch in stripped):
                raise ValueError("model must not contain control characters")
            return stripped
        return v

    @field_validator("occurred_at")
    @classmethod
    def validate_occurred_at(cls, v: datetime) -> datetime:
        """Ensure occurred_at is timezone-aware and within allowed replay/skew bounds."""
        if v.tzinfo is None or v.utcoffset() is None:
            raise ValueError("occurred_at must be timezone-aware")
        now = datetime.now(UTC)
        if v > now + MAX_FUTURE_OFFSET:
            raise ValueError("occurred_at cannot be more than 5 minutes in the future")
        if v < now - MAX_PAST_AGE:
            raise ValueError("occurred_at cannot be older than 30 days")
        return v

    @model_validator(mode="after")
    def validate_cross_field_rules(self) -> "IngestEventRequest":
        """Validate total_tokens equality and error_type status rules."""
        expected_total = self.input_tokens + self.output_tokens
        if self.total_tokens is not None and self.total_tokens != expected_total:
            raise ValueError("total_tokens must equal input_tokens + output_tokens")
        if self.status == "success" and self.error_type is not None:
            raise ValueError("error_type is only allowed when status is 'error'")
        return self


class IngestEventCreatedResponse(BaseModel):
    """Response returned with HTTP 201 when a new usage event is persisted."""

    status: Literal["created"] = "created"
    id: int


class IngestEventDuplicateResponse(BaseModel):
    """Response returned with HTTP 200 when an idempotency key already exists."""

    status: Literal["duplicate"] = "duplicate"
