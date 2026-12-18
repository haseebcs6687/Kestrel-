"""Fernet symmetric encryption helpers for provider API credentials (fail-closed)."""

from cryptography.fernet import Fernet, InvalidToken
from pydantic import SecretStr


class ProviderCredentialsKeyError(Exception):
    """Raised when PROVIDER_CREDENTIALS_KEY is missing, invalid, or cannot decrypt ciphertext."""


def _extract_raw_key(key: SecretStr | str | None) -> str:
    if key is None:
        return ""
    if isinstance(key, SecretStr):
        return key.get_secret_value().strip()
    return key.strip()


def _build_fernet(key: SecretStr | str | None) -> Fernet:
    raw = _extract_raw_key(key)
    if not raw:
        raise ProviderCredentialsKeyError("PROVIDER_CREDENTIALS_KEY is not configured")
    try:
        return Fernet(raw.encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        raise ProviderCredentialsKeyError("PROVIDER_CREDENTIALS_KEY is invalid") from None


def encrypt_api_key(plaintext: str, key: SecretStr | str | None) -> bytes:
    """Encrypt a non-empty provider API key using Fernet; fails closed without a valid key."""
    if not plaintext:
        raise ValueError("Provider API key must not be empty")
    fernet = _build_fernet(key)
    return fernet.encrypt(plaintext.encode("utf-8"))


def decrypt_api_key(ciphertext: bytes, key: SecretStr | str | None) -> str:
    """Decrypt stored provider ciphertext using Fernet; fails closed on missing/mismatched key."""
    fernet = _build_fernet(key)
    try:
        plaintext_bytes = fernet.decrypt(ciphertext)
    except InvalidToken:
        raise ProviderCredentialsKeyError(
            "Stored provider credentials cannot be decrypted with active key"
        ) from None
    return plaintext_bytes.decode("utf-8")
