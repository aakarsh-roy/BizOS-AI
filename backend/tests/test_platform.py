import json
import logging

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.db import system
from app.db.client import get_database
from tests.conftest import new_client

GOOD = {"ENVIRONMENT": "production", "JWT_SECRET_KEY": "k" * 40, "FRONTEND_URL": "https://chat.example.com"}


def settings(**kw):
    return Settings(_env_file=None, **{"EMBEDDING_PROVIDER": "auto", "CRAWLER_ALLOW_PRIVATE": False, "LLM_PROVIDER": "auto"} | GOOD | kw)


def test_production_settings():
    assert settings().is_production


@pytest.mark.parametrize("bad,word", [({"JWT_SECRET_KEY": "short"}, "JWT_SECRET_KEY"), ({"JWT_SECRET_KEY": "change-this-secret-key-in-production-please"}, "JWT_SECRET_KEY"),
                                      ({"CRAWLER_ALLOW_PRIVATE": True}, "CRAWLER"), ({"BILLING_PROVIDER": "test"}, "BILLING"), ({"BILLING_PROVIDER": "stripe"}, "STRIPE"),
                                      ({"BILLING_PROVIDER": "razorpay"}, "RAZORPAY"), ({"SMTP_HOST": "smtp.example.com"}, "EMAIL_FROM"), ({"LLM_PROVIDER": "live", "LLM_API_KEY": ""}, "LLM_API_KEY"),
                                      ({"FRONTEND_URL": "chat.example.com"}, "FRONTEND_URL"), ({"EMBEDDING_PROVIDER": "hash"}, "EMBEDDING")])
def test_unsafe_settings_stop_the_start(bad, word):
    with pytest.raises(ValidationError, match=word):
        settings(**bad)


async def test_health(client):
    assert (await client.get("/api/health/live")).json() == {"status": "ok"}
    assert (await client.get("/api/health/ready")).status_code == 200


async def test_not_ready_without_database(client, monkeypatch):
    async def down():
        return False
    monkeypatch.setattr("app.main.ping", down)
    assert (await client.get("/api/health/ready")).status_code == 503


async def test_request_id_and_headers(client):
    r = await client.get("/api/health/live", headers={"X-Request-ID": "abc-12345678"})
    assert r.headers["x-request-id"] == "abc-12345678"
    r = await client.get("/api/nothing-here", headers={"X-Request-ID": "bad id\n<script>"})
    assert r.status_code == 404 and r.json()["request_id"] == r.headers["x-request-id"] and "<" not in r.headers["x-request-id"]
    for name, value in {"x-content-type-options": "nosniff", "x-frame-options": "DENY", "cache-control": "no-store"}.items():
        assert r.headers[name] == value
    assert "default-src 'none'" in r.headers["content-security-policy"]


async def test_cookie_requests_need_the_custom_header(alice):
    async with new_client(headers={}, cookies=dict(alice.http.cookies)) as c:
        r = await c.post("/api/leads", json={"name": "x", "email": "x@example.com"})
        assert r.status_code == 403 and r.json()["error"]["code"] == "csrf"


async def test_cors(client):
    ask = {"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"}
    r = await client.options("/api/leads", headers=ask)
    assert r.status_code == 403 and "access-control-allow-origin" not in r.headers
    r = await client.options("/api/widget/chat", headers=ask)
    assert r.status_code == 204 and r.headers["access-control-allow-origin"] == "https://evil.example"
    assert "access-control-allow-credentials" not in r.headers
    r = await client.get("/api/public/brand", headers={"Origin": "http://app.test"})
    assert r.headers["access-control-allow-credentials"] == "true"


async def test_large_bodies_are_refused(client):
    r = await client.post("/api/auth/login", json={"email": "a@example.com", "password": "x" * 300_000})
    assert r.status_code == 413

    async def chunks():  # no Content-Length
        for _ in range(40):
            yield b"x" * 10_000
    r = await client.post("/api/auth/login", content=chunks(), headers={"Content-Type": "application/json"})
    assert r.status_code == 413


async def test_unexpected_errors_are_hidden(client, monkeypatch):
    async def boom():
        raise RuntimeError("mongodb://user:secret@host")
    monkeypatch.setattr("app.api.chatbot.system.demo_bot_id", boom)
    r = await client.get("/api/public/brand")
    assert r.status_code == 500 and "secret" not in r.text and r.json()["error"]["code"] == "server_error"


@pytest.mark.parametrize("path", ["/api/tickets/xyz", "/api/leads/123", "/api/conversations/%00"])
async def test_bad_ids_are_not_found(alice, path):
    assert (await alice.get(path)).status_code == 404


@pytest.mark.parametrize("q", ["[", "(a+)+$", "\\", "*", ".*", "$where"])
async def test_search_text_is_not_a_pattern(alice, q):
    await alice.post("/api/leads", json={"name": "plain", "email": "p@example.com"})
    for path in ("/api/leads", "/api/tickets", "/api/conversations", "/api/knowledge/sources", "/api/privacy/visitors"):
        r = await alice.get(path, params={"q": q})
        assert r.status_code == 200 and r.json()["total"] == 0


def test_logs_are_json_with_request_id():
    from app.core.logging import JsonFormatter, request_id_var
    token = request_id_var.set("req-1")
    rec = logging.makeLogRecord({"name": "t", "levelname": "INFO", "msg": "hi %s", "args": ("x",), "status": 200})
    out = json.loads(JsonFormatter().format(rec))
    request_id_var.reset(token)
    assert out["message"] == "hi x" and out["request_id"] == "req-1" and out["status"] == 200


async def test_migration_of_earlier_data():
    """Documents written by the first version of the product stay readable."""
    from bson import ObjectId

    from app.db.client import get_database
    from app.db.schema import _m001_single_schema, _m003_time_zone
    from app.db.tenant import now
    db, ws = get_database(), str(ObjectId())
    conv = (await db.conversations.insert_one({"title": "old", "agent_type": "widget", "company_id": ws, "created_at": now(), "updated_at": now()})).inserted_id
    await db.messages.insert_many([{"conversation_id": str(conv), "role": r, "content": r, "sources": [{"source": "a.pdf", "relevance": 1}], "created_at": now()} for r in ("user", "assistant")])
    await db.documents.insert_one({"company_id": ws, "filename": "a.pdf", "file_url": "https://x/a.pdf", "file_type": "pdf", "status": "completed", "chunk_count": 3, "uploaded_at": now()})
    await db.tickets.insert_one({"company_id": ws, "title": "t", "description": "d", "priority": "low", "status": "open", "created_by": "chatbot", "created_at": now(), "updated_at": now()})
    await db.leads.insert_one({"company_id": ws, "name": "n", "email": "n@example.com", "notes": "called", "created_at": now()})
    await _m001_single_schema(db)
    await _m001_single_schema(db)  # running it again changes nothing
    from app.db.tenant import TenantDB
    old = (await db.companies.insert_one({"name": "Old", "created_at": now()})).inserted_id
    await _m003_time_zone(db)
    assert (await db.companies.find_one({"_id": old}))["timezone"] == "Asia/Kolkata"
    from app.knowledge.ingest import source_view
    from app.services.chat import message_view
    from app.services.records import lead_view, ticket_view
    t = TenantDB(ws)
    msgs = [message_view(m) async for m in t.messages.find({})]
    assert [m["role"] for m in msgs] == ["visitor", "bot"] and msgs[0]["text"] == "user"
    assert source_view(await t.sources.find_one({}))["status"] == "ready"
    assert ticket_view(await t.tickets.find_one({}), {})["reference"] == "T-1001"
    assert lead_view(await t.leads.find_one({}), {})["notes"][0]["text"] == "called"


async def test_error_tracking_sends_no_personal_data(client, monkeypatch):
    import sentry_sdk

    from app.core.config import get_settings
    from app.core.observability import setup_error_tracking
    sent = []

    class Transport(sentry_sdk.transport.Transport):
        def capture_envelope(self, envelope):
            sent.extend(e for i in envelope.items if (e := i.get_event()))

    async def boom():
        customer_email = "@".join(["private", "example.com"])
        raise RuntimeError(f"failed for {len(customer_email)}")
    monkeypatch.setattr(get_settings(), "SENTRY_DSN", "https://key@errors.example/1")
    monkeypatch.setattr("app.api.chatbot.system.demo_bot_id", boom)
    setup_error_tracking(Transport({"dsn": "https://key@errors.example/1"}))
    try:
        r = await client.get("/api/public/brand", headers={"Cookie": "bz_access=secret-token"})
        sentry_sdk.flush()
        assert r.status_code == 500 and sent
        for exc in sent[-1]["exception"]["values"]:
            for frame in exc["stacktrace"]["frames"]:  # source lines of this very test are part of the trace
                assert "vars" not in frame
                for key in ("pre_context", "context_line", "post_context"):
                    frame.pop(key, None)
        assert "private@example.com" not in str(sent) and "secret-token" not in str(sent)
        assert sent[-1]["tags"]["request_id"] == r.json()["request_id"]
    finally:
        sentry_sdk.get_client().close()
        sentry_sdk.get_global_scope().set_client(None)


async def test_invitation_links_are_not_logged(client, monkeypatch):
    lines = []
    monkeypatch.setattr("app.core.middleware.log.info", lambda msg, extra=None: lines.append(extra))
    await client.get("/api/auth/invite/this-is-a-one-time-secret")
    assert lines and "one-time" not in str(lines) and lines[0]["path"] == "/api/auth/invite/***"


# ── Job queue ──────────────────────────────────────────────────────────────
@pytest.fixture
async def empty_queue():
    await get_database().jobs.delete_many({})


async def test_request_during_a_running_job_runs_it_again(empty_queue):
    await system.enqueue_job("retention", None, {}, key="k:1")
    job = await system.claim_job(60)
    assert await system.enqueue_job("retention", None, {}, key="k:1") is None
    await system.finish_job(job, {"status": "done"})
    second = await system.claim_job(60)
    assert second and second["_id"] == job["_id"] and second["attempts"] == 1
    await system.finish_job(second, {"status": "done"})
    assert await system.claim_job(60) is None
    assert await system.enqueue_job("retention", None, {}, key="k:1")


async def test_request_during_a_retry_pause_runs_at_once(empty_queue):
    await system.enqueue_job("retention", None, {}, key="k:2", delay=300)
    assert await system.claim_job(60) is None
    await system.enqueue_job("retention", None, {}, key="k:2")
    assert await system.claim_job(60)


async def test_worker_that_lost_its_lease_cannot_close_the_job(empty_queue):
    await system.enqueue_job("retention", None, {}, key="k:3")
    slow = await system.claim_job(0)
    fast = await system.claim_job(60)
    assert slow["_id"] == fast["_id"]
    await system.finish_job(slow, {"status": "failed"})
    await system.extend_job(slow, 9999)
    now_stored = await get_database().jobs.find_one({"_id": fast["_id"]})
    assert now_stored["status"] == "running" and now_stored["key"] == "k:3" and now_stored["lease_until"] == fast["lease_until"]


async def test_email_does_not_wait_behind_imports(empty_queue):
    await system.enqueue_job("ingest", "0" * 24, {"source_id": "x"})
    await system.enqueue_job("email", None, {"to": "a@example.com"})
    assert (await system.claim_job(60, "email"))["kind"] == "email" and await system.claim_job(60, "email") is None
