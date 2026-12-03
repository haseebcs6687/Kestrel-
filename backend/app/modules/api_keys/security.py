"""API key cryptographic generation and SHA-256 hashing helpers (ADR-019, ADR-032)."""

import hashlib
import secrets

API_KEY_PREFIX = "kst_"
API_KEY_DISPLAY_PREFIX_LEN = 12
MAX_API_KEY_LENGTH = 128


def hash_api_key(raw_key: str) -> str:
    """Compute the deterministic unsalted SHA-256 hex digest for a raw API key."""
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def generate_api_key() -> tuple[str, str, str]:
    """Generate a new API key tuple: (full_key, key_prefix, key_hash).

    The raw key uses the 'kst_' prefix followed by 32 URL-safe random bytes (256 bits).
    """
    full_key = f"{API_KEY_PREFIX}{secrets.token_urlsafe(32)}"
    key_prefix = full_key[:API_KEY_DISPLAY_PREFIX_LEN]
    key_hash = hash_api_key(full_key)
    return full_key, key_prefix, key_hash
