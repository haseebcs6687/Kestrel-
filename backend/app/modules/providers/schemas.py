"""Pydantic request and response schemas for workspace provider connections."""

import uuid
from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

from app.modules.providers.adapters import DEFAULT_GEMINI_BASE_URL, DEFAULT_OLLAMA_BASE_URL

ProviderTypeLiteral = Literal["openai_compatible", "gemini", "ollama"]
HealthStatusLiteral = Literal["healthy", "degraded", "unhealthy"]
LatestHealthStatusLiteral = Literal["healthy", "degraded", "unhealthy", "unchecked"]


def _has_control_chars(value: str) -> bool:
    return any(ord(ch) < 32 or ord(ch) == 127 for ch in value)


def _validate_base_url(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 2048 or _has_control_chars(cleaned):
        raise ValueError("base_url must be a valid HTTP(S) URL up to 2048 characters")
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or not parsed.hostname:
        raise ValueError("base_url must use http:// or https:// with a valid host")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("base_url must not contain embedded credentials")
    return cleaned.rstrip("/")


def _validate_optional_model(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 128 or _has_control_chars(cleaned):
        raise ValueError("default_model must be 1..128 printable characters")
    return cleaned


def _validate_name(value: str) -> str:
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 120 or _has_control_chars(cleaned):
        raise ValueError("name must be 1..120 printable characters")
    return cleaned


class ProviderCreate(BaseModel):
    """Admin request payload to register an upstream LLM provider connection."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    provider_type: ProviderTypeLiteral
    base_url: str | None = Field(default=None, max_length=2048)
    default_model: str | None = Field(default=None, max_length=128)
    api_key: SecretStr | None = None
    is_enabled: bool = True

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return _validate_name(v)

    @field_validator("base_url")
    @classmethod
    def check_base_url(cls, v: str | None) -> str | None:
        return _validate_base_url(v)

    @field_validator("default_model")
    @classmethod
    def check_default_model(cls, v: str | None) -> str | None:
        return _validate_optional_model(v)

    @field_validator("api_key", mode="before")
    @classmethod
    def normalize_api_key(cls, v: object) -> object:
        if isinstance(v, str):
            trimmed = v.strip()
            if not trimmed:
                return None
            if _has_control_chars(trimmed):
                raise ValueError("api_key must not contain control characters")
            return trimmed
        return v

    @model_validator(mode="after")
    def resolve_defaults(self) -> "ProviderCreate":
        if self.base_url is None:
            if self.provider_type == "openai_compatible":
                raise ValueError("base_url is required for openai_compatible providers")
            if self.provider_type == "gemini":
                self.base_url = DEFAULT_GEMINI_BASE_URL
            elif self.provider_type == "ollama":
                self.base_url = DEFAULT_OLLAMA_BASE_URL
        return self


class ProviderUpdate(BaseModel):
    """Admin request payload to update provider metadata, enabled state, or rotate/clear key."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    base_url: str | None = Field(default=None, max_length=2048)
    default_model: str | None = Field(default=None, max_length=128)
    api_key: SecretStr | None = None
    clear_api_key: bool = False
    is_enabled: bool | None = None

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _validate_name(v)

    @field_validator("base_url")
    @classmethod
    def check_base_url(cls, v: str | None) -> str | None:
        return _validate_base_url(v)

    @field_validator("default_model")
    @classmethod
    def check_default_model(cls, v: str | None) -> str | None:
        return _validate_optional_model(v)

    @field_validator("api_key", mode="before")
    @classmethod
    def normalize_api_key(cls, v: object) -> object:
        if isinstance(v, str):
            trimmed = v.strip()
            if not trimmed:
                return None
            if _has_control_chars(trimmed):
                raise ValueError("api_key must not contain control characters")
            return trimmed
        return v


class ProviderConnectionRead(BaseModel):
    """Public provider connection response (never includes plaintext or ciphertext secret)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    provider_type: ProviderTypeLiteral
    base_url: str | None
    default_model: str | None
    has_api_key: bool
    is_enabled: bool
    created_by_user_id: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    latest_status: LatestHealthStatusLiteral = "unchecked"
    last_checked_at: datetime | None = None
    latest_latency_ms: int | None = None
    latest_error_type: str | None = None


class ProviderHealthCheckRead(BaseModel):
    """Single probe result returned on manual check execution and history listing."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    provider_connection_id: uuid.UUID
    status: HealthStatusLiteral
    latency_ms: int | None
    error_type: str | None
    checked_at: datetime
