"""Passwords, tokens and one-way hashes."""

import asyncio
import hashlib
import secrets
from datetime import timedelta

import bcrypt
import jwt

from app.core.config import get_settings
from app.core.errors import ApiError
from app.db.tenant import now

_ALG = "HS256"
_DUMMY = bcrypt.hashpw(b"no-such-user", bcrypt.gensalt(rounds=11))


class SessionExpired(ApiError):
    status, code = 401, "session_expired"

    def __init__(self, message: str = "Your session has ended. Please sign in again."):
        super().__init__(message)


def _pw(password: str) -> bytes:
    return password.encode()[:72]  # bcrypt's own limit


async def hash_password(password: str) -> str:
    return (await asyncio.to_thread(bcrypt.hashpw, _pw(password), bcrypt.gensalt(rounds=11))).decode()


async def verify_password(password: str, hashed: str | None) -> bool:
    """Takes the same time whether or not the account exists."""
    ok = await asyncio.to_thread(bcrypt.checkpw, _pw(password), hashed.encode() if hashed else _DUMMY)
    return ok and hashed is not None


def new_secret() -> str:
    return secrets.token_urlsafe(32)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def issue_token(kind: str, claims: dict, ttl: timedelta) -> str:
    t = now()
    return jwt.encode({**claims, "aud": kind, "iat": t, "exp": t + ttl}, get_settings().JWT_SECRET_KEY, algorithm=_ALG)


def read_token(kind: str, token: str) -> dict:
    try:
        return jwt.decode(token, get_settings().JWT_SECRET_KEY, algorithms=[_ALG], audience=kind,
                          options={"require": ["exp", "aud"]})
    except jwt.PyJWTError:
        raise SessionExpired() from None
