from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings

_password_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against its Argon2id hash."""
    try:
        return _password_hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def _derive_aes256_key() -> bytes:
    """Derive a deterministic 256-bit key from settings.encryption_key."""
    settings = get_settings()
    return hashlib.sha256(settings.encryption_key.encode("utf-8")).digest()


def encrypt_secret(plaintext: str | None) -> str | None:
    """Encrypt sensitive credentials (LLM keys, OAuth tokens) at rest using AES-256-GCM."""
    if plaintext is None or plaintext == "":
        return None
    key = _derive_aes256_key()
    nonce = os.urandom(12)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(nonce, plaintext.encode("utf-8"), None)
    payload = base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")
    return f"v1:{payload}"


def decrypt_secret(token: str | None) -> str | None:
    """Decrypt an AES-256-GCM encrypted credential."""
    if token is None or token == "":
        return None
    if not token.startswith("v1:"):
        raise ValueError("Unsupported encrypted secret format")
    raw = base64.urlsafe_b64decode(token[3:].encode("ascii"))
    nonce, ciphertext = raw[:12], raw[12:]
    aesgcm = AESGCM(_derive_aes256_key())
    return aesgcm.decrypt(nonce, ciphertext, None).decode("utf-8")


def create_access_token(subject: str, extra: Dict[str, Any] | None = None) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: Dict[str, Any] = {
        "sub": subject,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def create_refresh_token(subject: str) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: Dict[str, Any] = {
        "sub": subject,
        "type": "refresh",
        "iat": now,
        "exp": now + timedelta(days=settings.refresh_token_expire_days),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> Dict[str, Any]:
    settings = get_settings()
    return jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])


def generate_share_token() -> str:
    """Generate a high-entropy URL-safe accountability share token."""
    return secrets.token_urlsafe(24)


def sign_webhook_payload(secret: str, body: bytes) -> str:
    """Sign an outbound webhook payload with HMAC-SHA256."""
    return "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
