"""Pydantic schemas for administrative API key management."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CreateApiKeyRequest(BaseModel):
    """Payload schema for issuing a new workspace API key."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        """Strip whitespace and ensure name remains non-empty."""
        stripped = v.strip()
        if not stripped:
            raise ValueError("API key name must not be empty")
        return stripped


class ApiKeyCreatedResponse(BaseModel):
    """Response returned once upon API key creation containing the plaintext secret."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    key_prefix: str
    key: str
    created_at: datetime


class ApiKeyRead(BaseModel):
    """Response schema for listing workspace API keys without exposing secrets or hashes."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    key_prefix: str
    created_at: datetime
    last_used_at: datetime | None
    revoked_at: datetime | None
    created_by_user_id: uuid.UUID | None
