"""Outgoing requests to addresses chosen by customers (website import, webhooks).

The host is resolved once, every resolved address must be public, and the connection is made to that
checked address, so a DNS answer that changes later cannot redirect us. Redirects repeat the check.
"""

import asyncio
import ipaddress
import socket
import zlib
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

from app.core.config import get_settings

ALLOWED_PORTS = {80, 443, 8080, 8443}


class BlockedAddress(Exception):
    """The address must not be contacted."""


class FetchError(Exception):
    """The address could not be read. The message is safe to show."""


@dataclass
class Fetched:
    url: str
    status: int
    headers: httpx.Headers
    body: bytes


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        embedded = ip.ipv4_mapped or ip.sixtofour or (ip.teredo[1] if ip.teredo else None)
        if embedded is None and ip in ipaddress.ip_network("64:ff9b::/96"):
            embedded = ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
        if embedded is not None and not is_public(str(embedded)):
            return False
        if ip.is_site_local:
            return False
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_loopback or ip.is_link_local or ip.is_unspecified)


async def resolve(host: str, port: int) -> list[str]:
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(info[4][0]) for info in infos))


async def check_url(url: str) -> tuple[str, str]:
    """Return (url, address to connect to) or raise BlockedAddress / FetchError."""
    allow_private = get_settings().CRAWLER_ALLOW_PRIVATE
    try:
        parts = urlsplit(url)
        host, port = parts.hostname, parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError:
        raise BlockedAddress("This web address is not valid.") from None
    if parts.scheme not in ("http", "https") or not host or parts.username or parts.password:
        raise BlockedAddress("This web address is not valid.")
    if not allow_private and port not in ALLOWED_PORTS:
        raise BlockedAddress("This web address uses a port that is not allowed.")
    try:
        addresses = await asyncio.wait_for(resolve(host, port), 5)
    except (OSError, TimeoutError, UnicodeError):
        raise FetchError("We could not find this website. Check the address.") from None
    if not addresses:
        raise FetchError("We could not find this website. Check the address.")
    if not allow_private and not all(is_public(a) for a in addresses):
        raise BlockedAddress("This address points to a private network and cannot be used.")
    return url, addresses[0]


def _pin(url: str, address: str) -> tuple[str, dict, dict]:
    parts = urlsplit(url)
    ip = f"[{address}]" if ":" in address else address
    netloc = ip if parts.port is None else f"{ip}:{parts.port}"
    host = parts.netloc
    return (urlunsplit((parts.scheme, netloc, parts.path or "/", parts.query, "")), {"Host": host},
            {"sni_hostname": parts.hostname})


async def _body(resp: httpx.Response, max_bytes: int) -> bytes:
    """Unpack in bounded steps: httpx would expand a whole block first, and nested gzip can turn 64 KB into gigabytes."""
    encoding = resp.headers.get("content-encoding", "identity").strip().lower()
    if encoding not in ("identity", "gzip", ""):
        raise FetchError("This website sends its pages in a form we cannot read.")
    unzip = zlib.decompressobj(31) if encoding == "gzip" else None
    body = bytearray()
    try:
        async for part in resp.aiter_raw():
            body += unzip.decompress(part, max_bytes + 1 - len(body)) if unzip else part
            if len(body) > max_bytes:
                raise FetchError("This page is too large to import.")
    except zlib.error as exc:
        raise FetchError("This website sent a damaged page.") from exc
    return bytes(body)


async def fetch(url: str, *, method: str = "GET", headers: dict | None = None, content: bytes | None = None,
                max_bytes: int = 2_000_000, timeout: float = 15, max_redirects: int = 5,
                accept: tuple[str, ...] | None = None) -> Fetched:
    """Read a public URL with size, time and redirect limits."""
    try:
        async with asyncio.timeout(timeout):
            # trust_env=False: a proxy from the environment would connect on our behalf and skip the address check.
            async with httpx.AsyncClient(follow_redirects=False, trust_env=False, timeout=httpx.Timeout(timeout, connect=6)) as client:
                for _ in range(max_redirects + 1):
                    url, address = await check_url(url)
                    target, host_header, ext = _pin(url, address)
                    async with client.stream(method, target, headers={**(headers or {}), "Accept-Encoding": "gzip", **host_header},
                                             content=content, extensions=ext) as resp:
                        if resp.is_redirect and resp.headers.get("location"):
                            if max_redirects == 0:
                                return Fetched(url, resp.status_code, resp.headers, b"")
                            url = urljoin(url, resp.headers["location"])
                            continue
                        kind = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                        if accept and resp.status_code == 200 and kind and kind not in accept:
                            return Fetched(url, 415, resp.headers, b"")
                        return Fetched(url, resp.status_code, resp.headers, await _body(resp, max_bytes))
                raise FetchError("This page redirects too many times.")
    except TimeoutError:
        raise FetchError("The website took too long to answer.") from None
    except httpx.HTTPError as exc:
        raise FetchError("The website could not be reached.") from exc
