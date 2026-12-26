"""Database connection. Only modules inside app/db may import get_database (checked by a test)."""

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import get_settings

_client: AsyncMongoClient | None = None


async def connect() -> None:
    global _client
    settings = get_settings()
    _client = AsyncMongoClient(settings.MONGODB_URI, tz_aware=True, serverSelectionTimeoutMS=8000,
                               maxPoolSize=100, appname="bizos")
    try:
        await _client.admin.command("ping")
    except Exception as exc:
        await disconnect()
        raise RuntimeError(f"Cannot reach the database. Check MONGODB_URI. ({type(exc).__name__})") from None


async def disconnect() -> None:
    global _client
    if _client is not None:
        await _client.close()
        _client = None


async def ping() -> bool:
    if _client is None:
        return False
    try:
        await _client.admin.command("ping", maxTimeMS=2000)
        return True
    except Exception:
        return False


def get_client() -> AsyncMongoClient:
    if _client is None:
        raise RuntimeError("Database is not connected")
    return _client


def get_database() -> AsyncDatabase:
    return get_client()[get_settings().DATABASE_NAME]
