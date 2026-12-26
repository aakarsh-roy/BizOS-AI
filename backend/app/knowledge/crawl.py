"""Read a customer's website: same site only, respects robots.txt, uses the sitemap, bounded in every direction."""

import asyncio
import re
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from urllib.parse import urldefrag, urljoin, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.safe_http import BlockedAddress, FetchError, fetch
from app.knowledge.extract import Extracted, UnreadableFile
from app.knowledge.isolate import read_page

log = get_logger("knowledge.crawl")
MAX_SECONDS = 180
_SKIP = re.compile(r"\.(jpe?g|png|gif|webp|svg|ico|css|js|mjs|json|xml|zip|rar|mp[34]|mov|avi|woff2?|ttf|pdf|docx?|xlsx?|pptx?)$", re.I)
_SKIP_PATH = re.compile(r"/(cart|checkout|login|log-in|signin|sign-in|register|signup|account|wp-admin|wp-login|feed)(/|$|\.)", re.I)
_LOC = re.compile(rb"<loc>([^<]{1,2000})</loc>")
_TRACKING = re.compile(r"^(utm_|fbclid|gclid|ref$|session|sid$)", re.I)


@dataclass
class PageText:
    url: str
    doc: Extracted


def _site(url: str) -> str:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower().removeprefix("www.")
    return f"{host}:{parts.port}" if parts.port else host


def normalize(url: str) -> str:
    parts = urlsplit(urldefrag(url)[0])
    query = "&".join(p for p in parts.query.split("&") if p and not _TRACKING.match(p))
    path = parts.path or "/"
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), path, query, ""))


def _join(base: str, link: str) -> str:
    try:
        return urljoin(base, link)
    except ValueError:  # for example "http://[broken"
        return ""


async def crawl(start: str, max_pages: int, on_page: Callable[[int, int], Awaitable[None]] | None = None) -> list[PageText]:
    agent = re.sub(r"[^A-Za-z0-9]", "", get_settings().BRAND_NAME) + "Bot"
    headers = {"User-Agent": f"Mozilla/5.0 (compatible; {agent}/1.0)", "Accept": "text/html,application/xhtml+xml",
               "Accept-Language": "en,*;q=0.5"}
    deadline = time.monotonic() + MAX_SECONDS
    first = await fetch(start, headers=headers, accept=("text/html", "application/xhtml+xml"))
    if first.status in (401, 403, 429):
        raise FetchError("The website refused our visit. Allow our importer or upload a file instead.")
    if first.status == 415:
        raise FetchError("This address is not a web page.")
    if first.status != 200:
        raise FetchError(f"The website answered with an error ({first.status}).")
    site, base = _site(first.url), normalize(first.url)

    robots = RobotFileParser()
    sitemaps: list[str] = [urljoin(base, "/sitemap.xml")]
    try:
        r = await fetch(urljoin(base, "/robots.txt"), headers=headers, max_bytes=200_000, timeout=8)
        robots.parse(r.body.decode("utf-8", "replace").splitlines() if r.status == 200 else [])
        sitemaps = (robots.site_maps() or []) + sitemaps
    except (FetchError, BlockedAddress):
        robots.parse([])
    if not robots.can_fetch(agent, base):
        raise FetchError("The website's robots.txt does not allow importing it.")

    queue: deque[str] = deque()
    seen = {normalize(start), normalize(base)}

    def push(url: str) -> None:
        try:
            url = normalize(url)
            if not url.startswith(("http://", "https://")) or _site(url) != site or url in seen or len(seen) > 2000:
                return
            path = urlsplit(url).path
            if _SKIP.search(path) or _SKIP_PATH.search(path) or not robots.can_fetch(agent, url):
                return
        except ValueError:
            return
        seen.add(url)
        queue.append(url)

    pages: list[PageText] = []
    fingerprints: set[int] = set()

    def push_all(urls: list[str]) -> None:
        for url in urls:
            push(url)

    async def take(url: str, body: bytes) -> None:
        doc, links = await read_page(body, url)
        text = doc.text
        if len(text) > 40 and hash(text) not in fingerprints:
            fingerprints.add(hash(text))
            pages.append(PageText(url, doc))
        await asyncio.to_thread(push_all, [_join(url, link) for link in links])

    await take(base, first.body)
    for sitemap in dict.fromkeys(sitemaps[:3]):
        if _site(sitemap) != site:
            continue
        try:
            r = await fetch(sitemap, headers=headers, timeout=8)
            if r.status == 200:
                locs = _LOC.findall(r.body)[:300]
                await asyncio.to_thread(push_all, [loc.decode("utf-8", "replace").strip().replace("&amp;", "&") for loc in locs])
        except (FetchError, BlockedAddress):
            pass
    if on_page:
        await on_page(len(pages), min(max_pages, len(pages) + len(queue)))

    while queue and len(pages) < max_pages and time.monotonic() < deadline:
        url = queue.popleft()
        try:
            r = await fetch(url, headers=headers, accept=("text/html", "application/xhtml+xml"))
        except (FetchError, BlockedAddress) as exc:
            log.info("page skipped", extra={"url": url, "reason": str(exc)})
            continue
        if r.status == 200 and _site(r.url) == site:
            seen.add(normalize(r.url))
            try:
                await take(r.url, r.body)
            except UnreadableFile as exc:
                log.info("page skipped", extra={"url": url, "reason": str(exc)})
                continue
            if on_page:
                await on_page(len(pages), min(max_pages, len(pages) + len(queue)))
        await asyncio.sleep(0.05)
    if not pages:
        raise FetchError("We found no readable text on this website. It may need a browser to show its content. "
                         "Upload a file or add answers yourself.")
    return pages[:max_pages]
