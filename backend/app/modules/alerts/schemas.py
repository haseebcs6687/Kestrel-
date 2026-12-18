"""Pydantic request and response schemas for alert rules, alert incidents, and summaries."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.pricing.cost import format_usd

AlertMetricLiteral = Literal[
    "error_rate",
    "latency_p95_ms",
    "cost_usd_daily",
    "provider_unhealthy",
]
AlertComparatorLiteral = Literal["gt", "gte", "eq"]
AlertSeverityLiteral = Literal["info", "warning", "critical"]
AlertStatusLiteral = Literal["firing", "resolved"]


def _has_control_chars(value: str) -> bool:
    return any(ord(ch) < 32 or ord(ch) == 127 for ch in value)


def _validate_rule_name(value: str) -> str:
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 120 or _has_control_chars(cleaned):
        raise ValueError("name must be 1..120 printable characters")
    return cleaned


def _validate_scope_provider(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().lower()
    if not cleaned:
        return None
    if len(cleaned) > 64 or _has_control_chars(cleaned):
        raise ValueError("scope_provider must be 1..64 printable characters")
    return cleaned


def _validate_scope_model(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 128 or _has_control_chars(cleaned):
        raise ValueError("scope_model must be 1..128 printable characters")
    return cleaned


def _reject_bool_threshold(value: object) -> object:
    if isinstance(value, bool):
        raise ValueError("threshold must not be boolean")
    return value


def _coerce_decimal_8(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError("decimal amount must not be boolean")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("decimal amount must be finite")
        return format_usd(value)
    if isinstance(value, (int, str)):
        parsed = Decimal(str(value))
        if not parsed.is_finite():
            raise ValueError("decimal amount must be finite")
        return format_usd(parsed)
    raise ValueError("Unsupported decimal amount type")


class AlertRuleCreate(BaseModel):
    """Admin payload to create a workspace threshold alert rule."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    metric: AlertMetricLiteral
    comparator: AlertComparatorLiteral
    threshold: Decimal = Field(
        ge=Decimal("0"),
        max_digits=18,
        decimal_places=8,
        allow_inf_nan=False,
    )
    window_minutes: int = Field(gt=0, le=43200)
    scope_provider: str | None = Field(default=None, max_length=64)
    scope_model: str | None = Field(default=None, max_length=128)
    severity: AlertSeverityLiteral = "warning"
    is_enabled: bool = True

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return _validate_rule_name(v)

    @field_validator("threshold", mode="before")
    @classmethod
    def check_threshold_type(cls, v: object) -> object:
        return _reject_bool_threshold(v)

    @field_validator("scope_provider", mode="before")
    @classmethod
    def check_scope_provider(cls, v: str | None) -> str | None:
        return _validate_scope_provider(v)

    @field_validator("scope_model", mode="before")
    @classmethod
    def check_scope_model(cls, v: str | None) -> str | None:
        return _validate_scope_model(v)


class AlertRuleUpdate(BaseModel):
    """Admin payload to update an existing workspace alert rule."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    metric: AlertMetricLiteral | None = None
    comparator: AlertComparatorLiteral | None = None
    threshold: Decimal | None = Field(
        default=None,
        ge=Decimal("0"),
        max_digits=18,
        decimal_places=8,
        allow_inf_nan=False,
    )
    window_minutes: int | None = Field(default=None, gt=0, le=43200)
    scope_provider: str | None = Field(default=None, max_length=64)
    scope_model: str | None = Field(default=None, max_length=128)
    severity: AlertSeverityLiteral | None = None
    is_enabled: bool | None = None

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _validate_rule_name(v)

    @field_validator("threshold", mode="before")
    @classmethod
    def check_threshold_type(cls, v: object) -> object:
        return _reject_bool_threshold(v)

    @field_validator("scope_provider", mode="before")
    @classmethod
    def check_scope_provider(cls, v: str | None) -> str | None:
        return _validate_scope_provider(v)

    @field_validator("scope_model", mode="before")
    @classmethod
    def check_scope_model(cls, v: str | None) -> str | None:
        return _validate_scope_model(v)


class AlertRuleRead(BaseModel):
    """Public representation of a workspace alert rule."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    metric: AlertMetricLiteral
    comparator: AlertComparatorLiteral
    threshold: str
    window_minutes: int
    scope_provider: str | None
    scope_model: str | None
    severity: AlertSeverityLiteral
    is_enabled: bool
    created_by_user_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime

    @field_validator("threshold", mode="before")
    @classmethod
    def format_threshold_string(cls, v: object) -> str:
        formatted = _coerce_decimal_8(v)
        if formatted is None:
            raise ValueError("threshold must not be null")
        return formatted


class AlertRead(BaseModel):
    """Public representation of a firing or resolved alert incident."""

    id: uuid.UUID
    workspace_id: uuid.UUID
    rule_id: uuid.UUID
    rule_name: str
    metric: AlertMetricLiteral
    comparator: AlertComparatorLiteral
    threshold: str
    dedupe_key: str
    status: AlertStatusLiteral
    severity: AlertSeverityLiteral
    summary: str
    observed_value: str | None
    fired_at: datetime
    resolved_at: datetime | None
    acknowledged_at: datetime | None
    acknowledged_by_user_id: uuid.UUID | None


class AlertEvaluateResponse(BaseModel):
    """Counts returned after evaluating enabled alert rules for a workspace."""

    evaluated_rules: int
    fired: int
    kept_firing: int
    resolved: int
    noop: int


class AlertSummaryResponse(BaseModel):
    """Lightweight counts used by the topbar notification bell and alerts header."""

    firing_count: int
    unacknowledged_firing_count: int
    critical_firing_count: int
