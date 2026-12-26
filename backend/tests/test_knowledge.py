import asyncio
import io
from datetime import timedelta

import pytest
from docx import Document

from app.core import safe_http
from app.core.config import get_settings
from app.core.safe_http import BlockedAddress, FetchError, check_url, fetch, is_public
from app.db import system
from app.db.client import get_database
from app.db.tenant import TenantDB, now
from app.jobs.worker import drain, schedule_due_work
from app.knowledge.chunk import make_passages
from app.knowledge.extract import UnreadableFile, extract_file, extract_html
from tests.conftest import answer, visit


# ── Private addresses ──────────────────────────────────────────────────────
@pytest.mark.parametrize("ip", ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "240.0.0.1", "::1", "fc00::1", "fe80::1",
                                "::ffff:10.0.0.1", "::ffff:169.254.169.254", "64:ff9b::a00:1", "2002:7f00:1::", "::"])
def test_private_addresses(ip):
    assert not is_public(ip)


@pytest.mark.parametrize("ip", ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])
def test_public_addresses(ip):
    assert is_public(ip)


@pytest.fixture
def strict(monkeypatch):
    monkeypatch.setattr(get_settings(), "CRAWLER_ALLOW_PRIVATE", False)


def dns(monkeypatch, table):
    async def resolve(host, port):
        answers = table[host]
        return answers.pop(0) if answers and isinstance(answers[0], list) else answers
    monkeypatch.setattr(safe_http, "resolve", resolve)


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://localhost/", "http://2130706433/", "http://0x7f000001/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/", "ftp://example.com/",
                                 "file:///etc/passwd", "http://user:pass@example.com/", "http://example.com:22/", "http:///nohost", "gopher://x"])
async def test_blocked_urls(strict, monkeypatch, url):
    with pytest.raises((BlockedAddress, FetchError)):
        await check_url(url)


async def test_name_that_points_inside(strict, monkeypatch):
    dns(monkeypatch, {"inside.example": ["93.184.216.34", "10.0.0.5"]})
    with pytest.raises(BlockedAddress):
        await check_url("https://inside.example/")


class Site:
    """A small local web server."""

    def __init__(self, pages: dict, encoding: dict | None = None):
        self.pages, self.seen, self.encoding = pages, [], encoding or {}

    async def __aenter__(self):
        self.server = await asyncio.start_server(self._serve, "127.0.0.1", 0)
        self.port = self.server.sockets[0].getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"
        return self

    async def __aexit__(self, *_):
        self.server.close()

    async def _serve(self, reader, writer):
        head = (await reader.readuntil(b"\r\n\r\n")).decode()
        path = head.split(" ")[1]
        self.seen.append((path, head))
        page = self.pages.get(path, 404)
        page = page() if callable(page) else page
        if isinstance(page, int):
            out = f"HTTP/1.1 {page} X\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encode()
        elif isinstance(page, tuple):
            out = f"HTTP/1.1 302 Found\r\nLocation: {page[1]}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encode()
        else:
            body = page if isinstance(page, bytes) else page.encode()
            packed = f"Content-Encoding: {self.encoding[path]}\r\n" if path in self.encoding else ""
            kind = "text/plain" if path.endswith((".txt", ".xml")) else "text/html; charset=utf-8"
            out = f"HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\n{packed}Content-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body
        try:
            writer.write(out)
            await writer.drain()
            writer.close()
        except ConnectionError:
            pass


async def test_redirect_to_a_private_address_is_blocked(monkeypatch):
    """The first host is public, the redirect target is not. The check must run again."""
    real = is_public
    async with Site({"/start": ("to", "http://internal.example:80/admin")}) as site:
        monkeypatch.setattr(get_settings(), "CRAWLER_ALLOW_PRIVATE", False)
        monkeypatch.setattr(safe_http, "ALLOWED_PORTS", {80, site.port})
        monkeypatch.setattr(safe_http, "is_public", lambda a: a == "127.0.0.1" or real(a))
        dns(monkeypatch, {"shop.example": ["127.0.0.1"], "internal.example": ["10.0.0.5"]})
        with pytest.raises(BlockedAddress):
            await fetch(f"http://shop.example:{site.port}/start")


async def test_connection_uses_the_checked_address(monkeypatch):
    """DNS rebinding: a second lookup would give a private address, but there is no second lookup."""
    async with Site({"/": "<p>hello</p>"}) as site:
        lookups = [["127.0.0.1"], ["10.0.0.5"]]
        dns(monkeypatch, {"rebind.example": lookups})
        r = await fetch(f"http://rebind.example:{site.port}/")
        assert r.status == 200 and len(lookups) == 1
        assert f"rebind.example:{site.port}" in site.seen[0][1], "the original host name is still sent"


async def test_size_and_redirect_limits():
    async with Site({"/big": "x" * 50_000, "/loop": ("to", "/loop")}) as site:
        with pytest.raises(FetchError, match="too large"):
            await fetch(site.url + "/big", max_bytes=10_000)
        with pytest.raises(FetchError, match="too many"):
            await fetch(site.url + "/loop")


async def test_import_refuses_private_websites(alice, strict):
    r = await alice.post("/api/knowledge/websites", json={"url": "http://127.0.0.1:27017/"})
    assert r.status_code == 422 and "url" in r.json()["error"]["fields"]
    r = await alice.post("/api/webhooks", json={"url": "http://169.254.169.254/", "events": ["lead.created"]})
    assert r.status_code == 422


# ── Website import ─────────────────────────────────────────────────────────
PAGE = "<html><head><title>{t}</title></head><body><nav><a href='/'>home</a></nav><main><h1>{t}</h1><p>{b}</p></main></body></html>"


def shop_site():
    return {"/": PAGE.format(t="Home", b="Welcome to our pottery shop in Jaipur. "
                             "<a href='/clay?utm_source=x'>Clay</a> <a href='/private/x'>p</a> <a href='https://other.example/'>o</a> <a href='/cart'>c</a>"),
            "/clay": PAGE.format(t="Clay", b="Our red clay costs ₹240 per kilo and is dug near Khurja every spring."),
            "/hidden": PAGE.format(t="Kiln", b="Kiln hire costs ₹900 per firing, booked two days ahead by phone."),
            "/private/x": PAGE.format(t="Private", b="This page is not for robots at all, please stay away from it."),
            "/robots.txt": "User-agent: *\nDisallow: /private\n", "/sitemap.xml": "<urlset><url><loc>{base}/hidden</loc></url></urlset>"}


async def test_website_import_answers_and_cites(alice):
    pages = shop_site()
    async with Site(pages) as site:
        pages["/sitemap.xml"] = pages["/sitemap.xml"].format(base=site.url)
        r = await alice.post("/api/knowledge/websites", json={"url": site.url, "resync": "weekly"})
        assert r.json()["source"]["status"] == "queued"
        assert (await alice.post("/api/knowledge/websites", json={"url": site.url})).status_code == 409
        await drain()
        sid = r.json()["source"]["id"]
        data = (await alice.get(f"/api/knowledge/sources/{sid}")).json()
        assert data["source"]["status"] == "ready" and data["source"]["last_synced_at"]
        assert {p["url"].removeprefix(site.url) for p in data["pages"]} == {"/", "/clay", "/hidden"}
        assert not [p for p, _ in site.seen if p.startswith(("/private", "/cart"))]
        out = await (await visit(alice)).say("How much is red clay per kilo?")
        src = next(e for e in out if e["type"] == "sources")["items"]
        assert "240" in answer(out) and src[0]["url"] == site.url + "/clay"

        # A refresh that fails keeps the earlier content.
        good = dict(pages)
        pages.clear()
        pages["/"] = 500
        await alice.post(f"/api/knowledge/sources/{sid}/resync")
        for _ in range(3):
            await get_database().jobs.update_many({"status": "queued"}, {"$set": {"run_at": now()}})
            await drain()
        s = (await alice.get(f"/api/knowledge/sources/{sid}")).json()["source"]
        assert s["status"] == "ready" and "earlier version is still in use" in s["error"] and s["section_count"] > 0

        # The scheduled refresh picks up changed prices and drops the old text.
        pages.update(good)
        pages["/clay"] = PAGE.format(t="Clay", b="Our red clay costs ₹310 per kilo and is dug near Khurja every spring.")
        await get_database().documents.update_many({}, {"$set": {"next_sync_at": now() - timedelta(minutes=1)}})
        await schedule_due_work()
        await drain()
        out = answer(await (await visit(alice)).say("How much is red clay per kilo?"))
        assert "310" in out and "240" not in out


async def test_unreachable_website_retries_then_explains(alice):
    r = await alice.post("/api/knowledge/websites", json={"url": "http://127.0.0.1:9/"})
    sid = r.json()["source"]["id"]
    await drain()
    s = (await alice.get(f"/api/knowledge/sources/{sid}")).json()["source"]
    assert s["status"] == "queued" and s["error"]
    for _ in range(2):
        await get_database().jobs.update_many({"status": "queued"}, {"$set": {"run_at": now()}})
        await drain()
    s = (await alice.get(f"/api/knowledge/sources/{sid}")).json()["source"]
    assert s["status"] == "failed" and "could not be reached" in s["error"]


# ── Files ──────────────────────────────────────────────────────────────────
def make_docx() -> bytes:
    d = Document()
    d.add_heading("Workshop", 1)
    d.add_paragraph("Our beginners pottery workshop lasts three hours.")
    t = d.add_table(rows=2, cols=2)
    for cell, text in zip([c for r in t.rows for c in r.cells], ["Course", "Fee", "Glazing", "₹1,250"], strict=True):
        cell.text = text
    out = io.BytesIO()
    d.save(out)
    return out.getvalue()


def make_pdf(text: str) -> bytes:
    stream = f"BT /F1 14 Tf 50 700 Td ({text}) Tj ET".encode()
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>", b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
            b"<</Length %d>>stream\n%s\nendstream" % (len(stream), stream), b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    out, offsets = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj%s endobj\n" % (i, o)
    xref = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % xref


async def test_upload_docx_and_pdf(alice):
    for name, data in (("w.docx", make_docx()), ("lease.pdf", make_pdf("Studio lease costs 4500 rupees monthly"))):
        assert (await alice.post("/api/knowledge/files", files={"file": (name, data)})).status_code == 201
    await drain()
    items = (await alice.get("/api/knowledge/sources")).json()["items"]
    assert {i["status"] for i in items} == {"ready"}
    v = await visit(alice)
    assert "1,250" in answer(await v.say("What is the glazing fee?"))
    out = await v.say("How much is the studio lease?")
    assert "4500" in answer(out) and next(e for e in out if e["type"] == "sources")["items"][0]["title"] == "lease.pdf"


@pytest.mark.parametrize("name,data,word", [("a.exe", b"MZ\x90\x00" + b"x" * 50, "PDF, Word"), ("a.pdf", b"not a pdf at all", "PDF, Word"), ("a.doc", b"\xd0\xcf\x11\xe0abc", "docx"),
                                            ("a.docx", b"PK\x03\x04broken", "damaged"), ("a.txt", b"", "empty"), ("a.txt", b"abc\x00\x01\x02", "PDF, Word")])
async def test_bad_files_are_refused_with_a_reason(alice, name, data, word):
    r = await alice.post("/api/knowledge/files", files={"file": (name, data)})
    assert r.status_code == 400 and word in r.json()["error"]["message"]


async def test_large_file(alice):
    assert (await alice.post("/api/knowledge/files", files={"file": ("a.txt", b"x" * (10 * 1024 * 1024 + 5))})).status_code == 413


def test_unreadable_files():
    with pytest.raises(UnreadableFile, match="scan"):
        extract_file(make_pdf(""), "scan.pdf")
    with pytest.raises(UnreadableFile, match="damaged"):
        extract_file(b"%PDF-1.4 garbage", "x.pdf")


async def test_download_is_an_attachment(alice):
    r = await alice.post("/api/knowledge/files", files={"file": ("a<b>\"\n.txt", b"<script>alert(1)</script> long enough")})
    got = await alice.get(f"/api/knowledge/sources/{r.json()['source']['id']}/file")
    assert got.headers["content-type"] == "application/octet-stream" and got.headers["content-disposition"].startswith("attachment")


async def test_delete_removes_passages_and_file(alice):
    r = await alice.post("/api/knowledge/files", files={"file": ("a.txt", b"Our secret glaze is cobalt blue number seven")})
    await drain()
    sid, db = r.json()["source"]["id"], TenantDB(alice.workspace_id)
    assert await db.chunks.count({}) > 0 and await db.files.count({}) == 1
    v = await visit(alice)
    assert (await v.say("secret glaze?"))[-1]["answered"] is True
    assert (await alice.delete(f"/api/knowledge/sources/{sid}")).status_code == 200
    assert await db.chunks.count({}) == 0 and await db.files.count({}) == 0
    assert await get_database()["fs.files"].count_documents({"metadata.company_id": alice.workspace_id}) == 0
    assert (await v.say("secret glaze?"))[-1]["answered"] is False


async def test_edited_answer_replaces_the_old_one(alice):
    s = await alice.teach("Delivery cost?", "Delivery costs ₹50.")
    await alice.put(f"/api/knowledge/answers/{s['id']}", json={"question": "Delivery cost?", "answer": "Delivery costs ₹80."})
    await drain()
    out = answer(await (await visit(alice)).say("delivery cost?"))
    assert "80" in out and "50" not in out


async def test_job_survives_a_crash(alice):
    """A worker that died leaves an expired lease; the next worker picks the job up."""
    await alice.post("/api/knowledge/answers", json={"question": "abc def", "answer": "ghi jkl mno"})
    await get_database().jobs.update_many({"kind": "ingest", "status": "queued"}, {"$set": {"status": "running", "attempts": 1, "lease_until": now() - timedelta(seconds=1)}})
    await drain()
    assert (await alice.get("/api/knowledge/sources")).json()["items"][0]["status"] == "ready"


async def test_knowledge_gap_flow(alice):
    v = await visit(alice)
    for q in ("Do you sell gift vouchers?", "do you sell gift vouchers", "Is parking available?"):
        assert (await v.say(q))[-1]["answered"] is False
    await drain()
    gaps = (await alice.get("/api/knowledge/gaps")).json()
    assert gaps["total"] == 2 and gaps["items"][0]["count"] == 2
    r = await alice.post(f"/api/knowledge/gaps/{gaps['items'][0]['id']}/answer", json={"question": "Do you sell gift vouchers?", "answer": "Yes, from ₹500."})
    assert r.status_code == 201
    await drain()
    assert (await alice.get("/api/knowledge/gaps")).json()["total"] == 1
    assert "500" in answer(await v.say("Do you sell gift vouchers?"))


# ── Text structure ─────────────────────────────────────────────────────────
def test_html_structure():
    html = """<html><head><title>T</title><script>bad()</script></head><body><nav>Menu</nav><main><h1>Prices</h1><h2>Wash</h2><p>Cars are <b>washed</b> by hand.</p>
    <table><tr><th>Type</th><th>Fee</th></tr><tr><td>Small</td><td>₹200</td></tr></table><ul><li>Wax</li><li>Polish</li></ul></main><footer>Call 12345</footer></body></html>"""
    doc, _ = extract_html(html, "http://x/")
    text = {(b.heading, b.text) for b in doc.blocks}
    assert ("Prices > Wash", "Cars are washed by hand.") in text and ("Prices > Wash", "Type: Small; Fee: ₹200") in text and ("Prices > Wash", "- Wax") in text
    assert "bad()" not in doc.text and "Menu" not in doc.text and "12345" in doc.text


def test_passages_keep_table_rows_whole():
    rows = "".join(f"<tr><td>Item number {i}</td><td>₹{i}00</td><td>{'long text ' * 6}</td></tr>" for i in range(1, 30))
    doc, _ = extract_html(f"<html><body><h1>List</h1><table><tr><th>Name</th><th>Fee</th><th>Note</th></tr>{rows}</table></body></html>", "http://x/")
    passages = make_passages(doc)
    assert len(passages) > 3 and all(line.startswith("Name: ") for p in passages for line in p.text.split("\n"))
    assert all(p.heading == "List" for p in passages)


# ── Hostile content ────────────────────────────────────────────────────────
def pdf_bomb() -> bytes:
    """Twelve forms, each drawing the next one ten times: a few KB that need years to read."""
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]/Contents 4 0 R/Resources<</XObject<</F 5 0 R>>>>>>", b"<</Length 5>>stream\n/F Do\nendstream"]
    for n in range(6, 18):
        body = b"/F Do " * 10
        objs.append(b"<</Type/XObject/Subtype/Form/BBox[0 0 9 9]/Resources<</XObject<</F %d 0 R>>>>/Length %d>>stream\n%s\nendstream" % (n, len(body), body))
    objs.append(b"<</Type/XObject/Subtype/Form/BBox[0 0 9 9]/Length 3>>stream\nq Q\nendstream")
    out, offsets = b"%PDF-1.7\n", []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj%s endobj\n" % (i, o)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % (len(objs) + 1, xref)


async def test_file_that_never_finishes_is_given_up(alice, monkeypatch):
    monkeypatch.setattr("app.knowledge.isolate.SECONDS", 2)
    assert (await alice.post("/api/knowledge/files", files={"file": ("bomb.pdf", pdf_bomb())})).status_code == 201
    await asyncio.wait_for(drain(), 15)
    s = (await alice.get("/api/knowledge/sources")).json()["items"][0]
    assert s["status"] == "failed" and "too complicated" in s["error"]


def test_long_titles_and_column_names_are_not_repeated():
    long = "h" * 100_000
    doc, _ = extract_html(f"<title>{long}</title><table><tr><td>{long}<td>b</tr>" + "<tr><td>a<td>b</tr>" * 1000 + "</table>", "http://x/")
    assert len(doc.title) <= 150 and len(doc.text) < 150_000
    heading = extract_file(f"# {long}\n".encode() + b"some text here\n", "a.txt").blocks[0].heading
    assert len(heading) <= 150


async def test_packed_page_is_unpacked_in_bounds():
    import gzip
    page = b"<p>hello</p>"
    async with Site({"/ok": gzip.compress(page), "/bomb": gzip.compress(b"x" * 30_000_000), "/twice": gzip.compress(gzip.compress(page))},
                    encoding={"/ok": "gzip", "/bomb": "gzip", "/twice": "gzip, gzip"}) as site:
        assert (await fetch(site.url + "/ok")).body == page
        for path in ("/bomb", "/twice"):
            with pytest.raises(FetchError):
                await fetch(site.url + path, max_bytes=100_000)


async def test_hostile_sitemap_does_not_block_the_app(alice):
    pages = {"/": PAGE.format(t="Home", b="Welcome to our pottery shop in Jaipur, open all year round."), "/sitemap.xml": "<loc>" + " " * 60_000 + "<loc>" * 60_000}
    async with Site(pages) as site:
        await alice.post("/api/knowledge/websites", json={"url": site.url})
        await asyncio.wait_for(drain(), 15)
    assert (await alice.get("/api/knowledge/sources")).json()["items"][0]["status"] == "ready"


# ── Changes while an import runs ───────────────────────────────────────────
async def test_answer_edited_while_it_is_processed_is_not_lost(alice, monkeypatch):
    from app.knowledge import ingest
    real, sid = ingest._swap, None

    async def edit_then_swap(*args):
        monkeypatch.setattr(ingest, "_swap", real)
        r = await alice.put(f"/api/knowledge/answers/{sid}", json={"question": "Delivery cost?", "answer": "Delivery costs ₹80."})
        assert r.status_code == 200
        await real(*args)
    sid = (await alice.post("/api/knowledge/answers", json={"question": "Delivery cost?", "answer": "Delivery costs ₹50."})).json()["source"]["id"]
    monkeypatch.setattr(ingest, "_swap", edit_then_swap)
    await drain()
    out = answer(await (await visit(alice)).say("delivery cost?"))
    assert "80" in out and "50" not in out


async def test_passages_of_a_deleted_item_are_cleaned_up(alice):
    """The app stopped after storing passages of an item that was deleted meanwhile."""
    db, gone = TenantDB(alice.workspace_id), "f" * 24
    await db.chunks.insert({"document_id": gone, "content": "ghost"})
    await system.enqueue_job("ingest", alice.workspace_id, {"source_id": gone}, key=f"ingest:{gone}")
    await drain()
    assert await db.chunks.count({}) == 0
