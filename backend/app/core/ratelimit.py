"""Limits per address, visitor, account or workspace. Counters live in the database, so they hold across instances."""

import ipaddress

from fastapi import Request

from app.core.config import get_settings
from app.core.errors import TooManyRequests
from app.db import system


def client_ip(request: Request) -> str:
    """The address added by our outermost trusted proxy. Anything to the left can be forged by the caller."""
    hops = get_settings().TRUSTED_PROXY_HOPS
    peer = request.client.host if request.client else "unknown"
    if hops:
        chain = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if len(chain) >= hops:
            try:
                ip = ipaddress.ip_address(chain[-hops])
                # One IPv6 customer owns a whole /64.
                return str(ipaddress.ip_network(f"{ip}/64", strict=False)) if ip.version == 6 else str(ip)
            except ValueError:
                pass
    return peer


async def limit(name: str, who: str, times: int, seconds: int = 60, message: str | None = None) -> None:
    count, retry = await system.hit_counter(f"{name}:{who}", seconds)
    if count > times:
        raise TooManyRequests(retry, message) if message else TooManyRequests(retry)
