"""Widget, inbox, tickets, leads, analytics, notifications, webhooks, billing and privacy."""

import hashlib
import hmac
import io
import json
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from PIL import Image

from app.core.config import get_settings
from app.db import system
from app.db.client import get_database
from app.db.tenant import TenantDB, now
from app.jobs.worker import drain
from app.services import billing
from tests.conftest import Visitor, add_member, answer, new_client, visit
from tests.test_knowledge import Site


# ── Widget ─────────────────────────────────────────────────────────────────
async def test_config_shows_only_public_fields(alice):
    await alice.put("/api/chatbot", json={"instructions": "Never mention the supplier Kumar", "suggested_questions": ["A?", " ", "B?"]})
    s = (await visit(alice)).session
    assert "Kumar" not in json.dumps(s) and "allowed_origins" not in s["config"] and s["config"]["suggested_questions"] == ["A?", "B?"]
    assert s["conversation"] is None and s["config"]["powered_by"]["text"]


async def test_unknown_bot(client):
    assert (await client.post("/api/widget/session", json={"bot_id": "does-not-exist"})).status_code == 404


async def test_origin_rules(alice):
    await alice.put("/api/chatbot", json={"allowed_origins": ["https://Shop.example/path", "http://localhost:8080"]})
    bot = await alice.bot_id()
    for origin, ok in (("https://shop.example", True), ("https://www.shop.example", True), ("http://localhost:8080", True), ("http://app.test", True), ("https://evil.example", False),
                       ("https://shop.example.evil.example", False), ("http://localhost:9999", False)):
        r = await new_client(headers={"Origin": origin}).post("/api/widget/session", json={"bot_id": bot})
        assert r.status_code == (200 if ok else 403), origin
    assert (await new_client(headers={}).post("/api/widget/session", json={"bot_id": bot})).status_code == 403, "a missing Origin is not a free pass"


async def test_install_detection(alice):
    assert (await alice.get("/api/chatbot/install")).json()["last_seen_at"] is None
    v = Visitor(await alice.bot_id())
    await v.start(page_url="https://shop.example/contact?email=private@example.com")
    data = (await alice.get("/api/chatbot/install")).json()
    assert data["last_seen_url"] == "https://shop.example/contact" and 'data-bot="' in data["snippet"]
    assert (await alice.get("/api/workspace/setup")).json()["setup"]["installed"] is True


async def test_resume_and_reset(alice):
    v = await visit(alice)
    await v.say("hello")
    again = Visitor(await alice.bot_id())
    s = await again.start(resume_token=v.session["resume_token"])
    assert [m["role"] for m in s["conversation"]["messages"]] == ["visitor", "bot"]
    assert (await again.http.post("/api/widget/reset")).status_code == 200
    assert (await again.start(resume_token=v.session["resume_token"]))["conversation"] is None
    assert (await alice.get("/api/conversations")).json()["total"] == 1


async def test_retry_with_same_client_id_is_not_doubled(alice):
    v = await visit(alice)
    a = await v.say("hello", client_id="same-client-id")
    b = await v.say("hello", client_id="same-client-id")
    assert a[-1]["message_id"] == b[-1]["message_id"] and answer(a) == answer(b)
    assert (await alice.get("/api/conversations")).json()["items"][0]["message_count"] == 2


async def test_limits_per_visitor_and_workspace(alice, monkeypatch):
    monkeypatch.setattr(get_settings(), "WIDGET_VISITOR_PER_MINUTE", 2)
    v = await visit(alice)
    await v.say("hello")
    await v.say("hello")
    r = await v.http.post("/api/widget/chat", json={"message": "hi", "client_id": "client-0099", "conversation_id": v.conversation_id})
    assert r.status_code == 429 and r.headers["retry-after"] and r.headers["access-control-allow-origin"]
    monkeypatch.setattr(get_settings(), "WIDGET_WORKSPACE_PER_MINUTE", 3)
    other = await visit(alice)
    await other.http.post("/api/widget/chat", json={"message": "hi", "client_id": "client-0001"})
    assert (await other.http.post("/api/widget/chat", json={"message": "hi", "client_id": "client-0002"})).status_code == 429


async def test_monthly_limit_offers_the_contact_form(alice):
    db = TenantDB(alice.workspace_id)
    await db.update_workspace({"$set": {"plan": "free"}})
    from app.services.usage import period
    await db.usage.update_one({"period": period()}, {"$set": {"ai_replies": 100}}, upsert=True)
    v = await visit(alice)
    out = await v.say("hello")
    assert {"type": "form", "form": "contact", "reason": "limit"} in out and not answer(out)
    r = await v.http.post("/api/widget/contact", json={"name": "Lee", "email": "Lee@example.com", "message": "Please call", "conversation_id": v.conversation_id})
    assert r.json()["reference"] == "T-1001"
    assert (await alice.get("/api/leads")).json()["items"][0]["email"] == "lee@example.com"


async def test_feedback(alice):
    v = await visit(alice)
    mid = (await v.say("hello"))[-1]["message_id"]
    for rating in ("down", "up"):
        assert (await v.http.post("/api/widget/feedback", json={"message_id": mid, "rating": rating})).status_code == 200
    s = (await alice.get("/api/analytics")).json()["summary"]
    assert (s["feedback_up"], s["feedback_down"]) == (1, 0)


async def test_visitor_can_delete_own_data_but_not_others_by_typing_an_email(alice):
    await alice.post("/api/leads", json={"name": "Real", "email": "real@example.com"})
    v = await visit(alice)
    await v.say("My name is Eve, email real@example.com, please contact me")
    await v.http.delete("/api/widget/me")
    assert (await alice.get("/api/conversations")).json()["total"] == 0
    assert (await alice.get("/api/leads")).json()["total"] == 1


# ── Handoff ────────────────────────────────────────────────────────────────
async def test_handoff_live_reply_and_back(alice):
    agent = await add_member(alice, "agent")
    v = await visit(alice)
    out = await v.say("I want to talk to a real person")
    assert out[-1]["status"] == "waiting"
    inbox = (await agent.get("/api/conversations", params={"status": "waiting"})).json()
    cid = inbox["items"][0]["id"]
    assert inbox["counts"]["waiting"] == 1 and inbox["items"][0]["unread"]
    out = await v.say("are you there?")
    assert [e["type"] for e in out] == ["start", "done"], "the bot stays silent while a person is expected"
    assert (await agent.post(f"/api/conversations/{cid}/reply", json={"text": "Hi, Ravi here"})).status_code == 201
    after = out[0]["visitor_message_id"]
    poll = (await v.http.get("/api/widget/messages", params={"conversation_id": cid, "after": after})).json()
    assert poll["status"] == "human" and [m["role"] for m in poll["messages"]] == ["system", "agent"] and poll["messages"][1]["author"] == "Agent"
    c = (await alice.get(f"/api/conversations/{cid}")).json()
    assert c["conversation"]["assignee"]["name"] == "Agent" and len(c["messages"]) == 5
    assert (await agent.post(f"/api/conversations/{cid}/handback")).json()["conversation"]["status"] == "bot"
    assert answer(await v.say("hello"))
    assert (await agent.post(f"/api/conversations/{cid}/close")).json()["conversation"]["status"] == "closed"
    assert answer(await v.say("hello again")), "writing again reopens the chat with the bot"
    assert (await alice.get("/api/analytics")).json()["summary"]["handoff_rate"] == 1


async def test_handoff_button_and_away_message(alice):
    await alice.put("/api/chatbot", json={"hours": {"enabled": True, "away_message": "Back at nine", "days": dict.fromkeys(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])}})
    v = await visit(alice)
    assert v.session["config"]["away"] == {"active": True, "message": "Back at nine"}
    await v.say("hello")
    r = await v.http.post("/api/widget/handoff", json={"conversation_id": v.conversation_id})
    assert r.json() == {"conversation_id": v.conversation_id, "status": "waiting", "message": "Back at nine"}
    fresh = await visit(alice)
    r = await fresh.http.post("/api/widget/handoff", json={})
    assert r.json()["status"] == "waiting" and r.json()["conversation_id"], "a person can be asked for before the first message"
    await alice.put("/api/chatbot", json={"actions": {"handoff": False}})
    assert (await v.http.post("/api/widget/handoff", json={"conversation_id": v.conversation_id})).status_code == 403


async def test_waiting_people_come_first_on_every_page(alice):
    waiting = []
    for i in range(5):
        v = await visit(alice)
        await v.say("I want to talk to a real person" if i in (0, 2) else f"hello {i}")
        waiting += [v.conversation_id] if i in (0, 2) else []
    seen = []
    for page in (1, 2, 3):
        r = (await alice.get("/api/conversations", params={"page": page, "page_size": 2})).json()
        assert r["total"] == 5
        seen += [c["id"] for c in r["items"]]
    assert seen[:2] == waiting[::-1] and len(set(seen)) == 5


async def test_inbox_search_and_filters(alice):
    for text in ("hello from Nagpur", "hello from Surat"):
        await (await visit(alice)).say(text)
    get = lambda **p: alice.get("/api/conversations", params=p)  # noqa: E731
    assert (await get(q="Surat")).json()["total"] == 1
    assert (await get(assignee="me")).json()["total"] == 0
    assert (await get(**{"from": "2020-01-01", "to": "2020-01-02"})).json()["total"] == 0
    assert (await get(status="bot", page_size=1)).json()["total"] == 2


# ── Tickets and leads ──────────────────────────────────────────────────────
async def test_ticket_life(alice, bob):
    t = (await alice.post("/api/tickets", json={"title": "Oven", "description": "broken", "priority": "high", "requester_email": "c@example.com"})).json()["ticket"]
    me = (await alice.get("/api/team")).json()["members"][0]["id"]
    stranger = (await bob.get("/api/team")).json()["members"][0]["id"]
    assert (await alice.patch(f"/api/tickets/{t['id']}", json={"assignee_id": stranger})).status_code == 422
    r = await alice.patch(f"/api/tickets/{t['id']}", json={"status": "in_progress", "assignee_id": me})
    assert r.json()["ticket"]["assignee"]["name"] == "Alice"
    assert (await alice.post(f"/api/tickets/{t['id']}/notes", json={"text": "called"})).json()["ticket"]["notes"][0]["author"] == "Alice"
    assert (await alice.get("/api/tickets", params={"assignee": "me", "status": "in_progress", "priority": "high", "q": "T-1001"})).json()["total"] == 1
    assert (await alice.patch(f"/api/tickets/{t['id']}", json={"assignee_id": None})).json()["ticket"]["assignee"] is None
    assert (await alice.patch(f"/api/tickets/{t['id']}", json={"status": "nonsense"})).status_code == 422
    assert (await alice.delete(f"/api/tickets/{t['id']}")).status_code == 200


async def test_csv_export_is_safe_for_spreadsheets(alice):
    await alice.post("/api/leads", json={"name": '=HYPERLINK("http://evil")', "email": "a@example.com", "phone": "+91 98765 43210"})
    r = await alice.get("/api/leads/export.csv")
    assert r.headers["content-type"].startswith("text/csv") and "'=HYPERLINK" in r.text and "+91 98765 43210" in r.text and "'+91" not in r.text


async def test_csv_export_has_dates_a_spreadsheet_reads(alice):
    await alice.patch("/api/workspace", json={"timezone": "Asia/Kolkata"})
    ticket = (await alice.post("/api/tickets", json={"title": "Late order", "description": "It is late"})).json()["ticket"]
    await alice.patch(f"/api/tickets/{ticket['id']}", json={"status": "in_progress"})
    row = (await alice.get("/api/tickets/export.csv")).text.splitlines()[1].split(",")
    local = datetime.fromisoformat(ticket["created_at"]).astimezone(ZoneInfo("Asia/Kolkata"))
    assert row[-1] == local.strftime("%Y-%m-%d %H:%M") and row[4] == "in progress"


async def test_lead_life(alice):
    x = (await alice.post("/api/leads", json={"name": "Lee", "email": "lee@example.com"})).json()["lead"]
    assert (await alice.patch(f"/api/leads/{x['id']}", json={"status": "won", "phone": "123456"})).json()["lead"]["status"] == "won"
    await alice.post("/api/leads", json={"name": "Lee again", "email": "LEE@example.com", "interest": "cakes"})
    other = (await alice.post("/api/leads", json={"name": "Mia", "email": "mia@example.com"})).json()["lead"]
    assert (await alice.patch(f"/api/leads/{other['id']}", json={"email": "LEE@example.com"})).status_code == 409
    assert (await alice.patch(f"/api/leads/{other['id']}", json={"email": "mia@example.com"})).status_code == 200
    await alice.delete(f"/api/leads/{other['id']}")
    items = (await alice.get("/api/leads")).json()
    assert items["total"] == 1 and items["items"][0]["name"] == "Lee" and items["items"][0]["interest"] == "cakes"


# ── Analytics ──────────────────────────────────────────────────────────────
async def test_analytics_are_counted_not_invented(alice):
    empty = (await alice.get("/api/analytics")).json()
    assert empty["summary"]["resolution_rate"] is None and empty["summary"]["conversations"] == 0 and len(empty["daily"]) == 30
    await alice.teach("Opening hours?", "We open at 9 am.")
    a, b, c = [await visit(alice) for _ in range(3)]
    await a.say("opening hours?")
    await b.say("opening hours please")
    await b.say("do you sell rockets?")
    await c.say("I want to talk to a real person")
    await alice.post("/api/chat/test", json={"message": "opening hours?"})
    s = await alice.get("/api/analytics")
    d = s.json()
    assert d["summary"]["conversations"] == 3 and d["summary"]["answer_rate"] == round(2 / 3, 4)
    assert d["summary"]["resolution_rate"] == round(1 / 3, 4) and d["summary"]["handoff_rate"] == round(1 / 3, 4)
    assert d["daily"][-1]["conversations"] == 3 and sum(h["count"] for h in d["busy_hours"]) == 3
    assert d["top_questions"][0]["count"] == 2
    assert (await alice.get("/api/analytics", params={"from": "2026-02-01", "to": "2026-01-01"})).status_code == 422
    assert "Conversations" in (await alice.get("/api/analytics/export.csv")).text
    agent = await add_member(alice, "agent")
    assert (await agent.get("/api/analytics")).json()["usage"]["estimated_cost_usd"] is None


# ── Notifications and webhooks ─────────────────────────────────────────────
async def test_team_is_emailed(alice):
    await alice.post("/api/leads", json={"name": "Lee <b>", "email": "lee@example.com"})
    await (await visit(alice)).say("I want to talk to a real person")
    await drain()
    subjects = [m["subject"] for m in await system.recent_emails(alice.email)]
    assert "New lead: Lee <b>" in subjects and "A visitor wants to talk to a person" in subjects
    from app.services.email import render
    assert "<b>" not in render("Lee <b>", ["<script>"], ["Go", 'http://x/"><script>'])[1].replace("<body", "")
    await alice.patch("/api/workspace", json={"notifications": {"on_lead": False, "on_ticket": True, "on_handoff": True, "recipients": ["team@example.com"]}})
    await alice.post("/api/leads", json={"name": "Quiet", "email": "quiet@example.com"})
    await alice.post("/api/tickets", json={"title": "Loud", "description": "xx"})
    await drain()
    assert ["Loud" in m["subject"] for m in await system.recent_emails("team@example.com")] == [True]


async def test_smtp_delivery(alice, monkeypatch):
    sent = []

    async def send(msg, **kw):
        sent.append((msg["To"], kw["hostname"]))
    monkeypatch.setattr("app.services.email.aiosmtplib.send", send)
    monkeypatch.setattr(get_settings(), "SMTP_HOST", "smtp.example.com")
    monkeypatch.setattr(get_settings(), "EMAIL_FROM", "a@example.com")
    await alice.post("/api/auth/forgot-password", json={"email": alice.email})
    await drain()
    assert (alice.email, "smtp.example.com") in sent
    newest = (await system.recent_emails(alice.email))[0]
    assert newest["status"] == "sent" and newest["text"] is None, "one-time links are not kept once sent"


async def test_smaller_plan_pauses_paid_features(alice):
    key = (await alice.post("/api/api-keys", json={"name": "k"})).json()["key"]
    async with Site({"/hook": "ok", "/": "<p>A page with enough words to be read by the importer.</p>"}) as site:
        await alice.post("/api/webhooks", json={"url": site.url + "/hook", "events": ["lead.created"]})
        await alice.post("/api/knowledge/websites", json={"url": site.url, "resync": "daily"})
        await drain()
        db = TenantDB(alice.workspace_id)
        await db.update_workspace({"$set": {"plan": "free"}})
        await db.sources.update_many({}, {"$set": {"next_sync_at": now() - timedelta(minutes=1)}})
        await alice.post("/api/leads", json={"name": "Lee", "email": "lee@example.com"})
        seen = len(site.seen)
        from app.jobs.worker import schedule_due_work
        await schedule_due_work()
        await drain()
        assert len(site.seen) == seen, "neither the webhook nor the refresh ran"
    async with new_client(headers={"Authorization": f"Bearer {key}"}) as c:
        assert (await c.get("/api/v1/leads")).status_code == 402


async def test_signed_webhook_with_retry(alice):
    answers = [500, "ok"]
    async with Site({"/hook": lambda: answers.pop(0)}) as site:
        r = await alice.post("/api/webhooks", json={"url": site.url + "/hook", "events": ["lead.created"]})
        secret, hid = r.json()["secret"], r.json()["webhook"]["id"]
        assert "secret" not in (await alice.get("/api/webhooks")).text
        await alice.post("/api/leads", json={"name": "Lee", "email": "lee@example.com"})
        await drain()
        first = (await alice.get(f"/api/webhooks/{hid}/deliveries")).json()["items"][0]
        assert first["status"] == "failed" and first["response_status"] == 500
        await get_database().jobs.update_many({"status": "queued"}, {"$set": {"run_at": now()}})
        await drain()
        item = (await alice.get(f"/api/webhooks/{hid}/deliveries")).json()["items"][0]
        assert item["status"] == "delivered" and item["attempts"] == 2
        head = {k.lower(): v for k, v in (line.split(": ", 1) for line in site.seen[-1][1].split("\r\n")[1:] if ": " in line)}
        assert head["x-webhook-event"] == "lead.created"
        ts, sig = (p.split("=", 1)[1] for p in head["x-webhook-signature"].split(","))
        doc = await get_database().webhook_deliveries.find_one({"company_id": alice.workspace_id})
        body = json.dumps({"id": str(doc["_id"]), **doc["payload"]}, default=str, ensure_ascii=False).encode()
        assert hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest() == sig


# ── Bot settings ───────────────────────────────────────────────────────────
@pytest.mark.parametrize("body", [{"appearance": {"color": "red;background:url(x)"}}, {"booking_url": "javascript:alert(1)"}, {"consent": {"privacy_url": "javascript:1"}}, {"tone": "rude"},
                                  {"suggested_questions": ["a"] * 5}, {"whatsapp_number": "12"}, {"hours": {"days": {"mon": {"open": "09:00", "close": "09:00"}}}}, {"public_id": "x"}])
async def test_bot_settings_are_checked(alice, body):
    assert (await alice.put("/api/chatbot", json=body)).status_code == 422


async def test_partial_bot_update_keeps_the_rest(alice):
    await alice.put("/api/chatbot", json={"appearance": {"color": "#123456"}, "greeting": {"enabled": True}})
    r = await alice.put("/api/chatbot", json={"appearance": {"position": "left"}, "hours": {"days": {"sun": {"open": "10:00", "close": "12:00"}}}})
    b = r.json()["chatbot"]
    assert b["appearance"]["color"] == "#123456" and b["appearance"]["position"] == "left" and b["greeting"]["text"] and b["hours"]["days"]["mon"]["open"] == "09:00"


async def test_logo_is_re_encoded(alice, client):
    buf = io.BytesIO()
    Image.new("RGB", (900, 500), "red").save(buf, "JPEG", comment=b"<script>alert(1)</script>")
    url = (await alice.post("/api/chatbot/logo", files={"file": ("x.jpg", buf.getvalue())})).json()["logo_url"]
    r = await client.get(url)
    assert r.headers["content-type"] == "image/png" and b"script" not in r.content and Image.open(io.BytesIO(r.content)).width == 256
    assert (await alice.post("/api/chatbot/logo", files={"file": ("x.svg", b"<svg onload=alert(1)>")})).status_code == 400
    assert (await visit(alice)).session["config"]["appearance"]["logo_url"] == "http://app.test" + url
    assert (await alice.delete("/api/chatbot/logo")).status_code == 200
    assert (await client.get(url)).status_code == 404
    # A knowledge file cannot be read through the public logo address.
    await alice.post("/api/knowledge/files", files={"file": ("a.txt", b"private price list for suppliers")})
    fid = (await get_database().file_index.find_one({"company_id": alice.workspace_id, "kind": "knowledge"}))["_id"]
    assert (await client.get(f"/api/public/logo/{fid}")).status_code == 404


# ── Billing ────────────────────────────────────────────────────────────────
async def test_billing_off_means_everything_included(alice):
    b = (await alice.get("/api/billing")).json()
    assert b["enabled"] is False and b["usage"]["limit"] is None
    assert (await alice.post("/api/billing/checkout", json={"plan": "starter"})).status_code == 404


async def test_test_checkout_and_plan_limits(alice, monkeypatch):
    monkeypatch.setattr(get_settings(), "BILLING_PROVIDER", "test")
    await TenantDB(alice.workspace_id).update_workspace({"$set": {"plan": "free"}})
    r = await alice.post("/api/team/invites", json={"email": "q@example.com", "role": "agent"})
    assert r.status_code == 402 and r.json()["error"]["code"] == "limit_reached"
    assert "test-checkout" in (await alice.post("/api/billing/checkout", json={"plan": "starter"})).json()["url"]
    assert (await alice.post("/api/billing/checkout", json={"plan": "unlimited"})).status_code == 422
    await alice.post("/api/billing/test-complete", json={"plan": "starter"})
    b = (await alice.get("/api/billing")).json()
    assert b["plan"] == "starter" and b["usage"]["limit"] == 1000 and b["test_mode"] is True
    assert (await alice.post("/api/team/invites", json={"email": "q@example.com", "role": "agent"})).status_code == 201
    assert (await alice.post("/api/api-keys", json={"name": "k"})).status_code == 402
    await alice.post("/api/billing/cancel")
    assert (await alice.get("/api/billing")).json()["plan"] == "free"
    assert (await alice.post("/api/knowledge/websites", json={"url": "http://127.0.0.1:9/", "resync": "daily"})).status_code == 402


def test_public_prices_match_enforced_limits():
    import re
    from pathlib import Path

    from app.services.plans import PLANS
    page = (Path(__file__).parents[2] / "frontend/lib/pricing.ts").read_text()
    shown = {i: (price, int(n)) for i, price, n in re.findall(r'id: "(\w+)".*?price: "([^"]+)".*?repliesPerMonth: (\d+)', page, re.S)}
    assert shown == {p.id: (p.price_label.split(" ")[0], p.ai_replies) for p in PLANS.values() if p.public}


def stripe_event(ws, status="active", kind="customer.subscription.updated", eid="evt_1", plan="growth"):
    return json.dumps({"id": eid, "type": kind, "data": {"object": {"id": "sub_1", "status": status, "current_period_end": 1900000000, "metadata": {"workspace_id": ws, "plan": plan}}}}).encode()


async def test_stripe_adapter(alice, client, monkeypatch):
    s = get_settings()
    for k, v in {"BILLING_PROVIDER": "stripe", "STRIPE_SECRET_KEY": "sk_test_x", "STRIPE_WEBHOOK_SECRET": "whsec", "STRIPE_PRICE_IDS": "growth=price_1"}.items():
        monkeypatch.setattr(s, k, v)
    calls = []
    billing.set_provider(billing.Stripe(httpx.MockTransport(lambda r: calls.append((r.url.path, r.content.decode())) or httpx.Response(200, json={"url": "https://checkout.stripe.com/x", "id": "x"}))))
    try:
        assert (await alice.post("/api/billing/checkout", json={"plan": "growth"})).json()["url"].startswith("https://checkout.stripe.com")
        assert alice.workspace_id in calls[0][1] and "price_1" in calls[0][1]

        async def send(body, secret=b"whsec", ts=None):
            ts = ts or int(time.time())
            sig = hmac.new(secret, f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
            return await client.post("/api/billing/webhook/stripe", content=body, headers={"Stripe-Signature": f"t={ts},v1={sig}"})
        body = stripe_event(alice.workspace_id)
        assert (await send(body, b"wrong")).status_code == 400
        assert (await send(body, ts=int(time.time()) - 4000)).status_code == 400
        assert (await client.post("/api/billing/webhook/razorpay", content=body)).status_code == 404
        plan = lambda: TenantDB(alice.workspace_id).workspace()  # noqa: E731
        assert (await plan())["plan"] != "growth"
        assert (await send(body)).status_code == 200
        assert (await plan())["plan"] == "growth"
        await send(stripe_event(alice.workspace_id, "past_due", eid="evt_2"))
        assert (await plan())["plan"] == "growth" and (await plan())["billing"]["status"] == "past_due"
        await send(stripe_event(alice.workspace_id, "canceled", "customer.subscription.deleted", "evt_3"))
        await send(body)  # an old event delivered again
        assert (await plan())["plan"] == "free"
        await alice.post("/api/billing/cancel")
    finally:
        billing.set_provider(None)


async def test_razorpay_adapter(alice, client, monkeypatch):
    s = get_settings()
    for k, v in {"BILLING_PROVIDER": "razorpay", "RAZORPAY_KEY_ID": "rzp_test_x", "RAZORPAY_KEY_SECRET": "x", "RAZORPAY_WEBHOOK_SECRET": "rz", "RAZORPAY_PLAN_IDS": "starter=plan_1"}.items():
        monkeypatch.setattr(s, k, v)
    billing.set_provider(billing.Razorpay(httpx.MockTransport(lambda r: httpx.Response(200, json={"short_url": "https://rzp.io/i/x"}))))
    try:
        assert "rzp.io" in (await alice.post("/api/billing/checkout", json={"plan": "starter"})).json()["url"]
        body = json.dumps({"event": "subscription.activated", "created_at": 1, "payload": {"subscription": {"entity": {
            "id": "sub_r", "current_end": 1900000000, "notes": {"workspace_id": alice.workspace_id, "plan": "starter"}}}}}).encode()
        sig = hmac.new(b"rz", body, hashlib.sha256).hexdigest()
        assert (await client.post("/api/billing/webhook/razorpay", content=body, headers={"X-Razorpay-Signature": "0" * 64})).status_code == 400
        assert (await client.post("/api/billing/webhook/razorpay", content=body, headers={"X-Razorpay-Signature": sig})).status_code == 200
        assert (await TenantDB(alice.workspace_id).workspace())["plan"] == "starter"
    finally:
        billing.set_provider(None)


# ── Privacy ────────────────────────────────────────────────────────────────
async def test_export_and_erase_one_visitor(alice):
    v = await visit(alice)
    await v.say("My name is Omar and my email is omar@example.com, please contact me")
    await v.say("Do you rent llamas? call 98765 43210")
    await drain()
    gap = (await alice.get("/api/knowledge/gaps")).json()["items"][0]
    assert "llamas" in gap["topic"] and "98765" not in gap["topic"]
    other = await visit(alice)
    await other.say("hello")
    found = (await alice.get("/api/privacy/visitors", params={"q": "omar"})).json()["items"]
    assert len(found) == 1 and found[0]["leads"] == 1
    data = (await alice.get(f"/api/privacy/visitors/{found[0]['visitor_id']}/export")).json()
    assert data["leads"][0]["email"] == "omar@example.com" and data["conversations"][0]["messages"]
    await alice.delete(f"/api/privacy/visitors/{found[0]['visitor_id']}")
    assert (await alice.get("/api/knowledge/gaps")).json()["total"] == 0
    assert "omar" not in (await alice.get("/api/leads")).text and (await alice.get("/api/conversations")).json()["total"] == 1


async def test_retention(alice):
    await (await visit(alice)).say("old chat hello")
    await (await visit(alice)).say("new chat hello")
    db = TenantDB(alice.workspace_id)
    old = await db.conversations.find_one({"title": "old chat hello"})
    await db.conversations.update_one({"_id": old["_id"]}, {"$set": {"updated_at": now() - timedelta(days=31)}})
    from app.services.privacy import apply_retention
    assert await apply_retention(db, 30) == 1
    assert await db.messages.count({"conversation_id": str(old["_id"])}) == 0 and await db.conversations.count({}) == 1


async def test_visitor_delete_covers_the_contact_form(alice):
    v = await visit(alice)
    await v.http.post("/api/widget/contact", json={"name": "Lee", "email": "lee@example.com", "message": "Please call"})
    assert (await alice.get("/api/tickets")).json()["total"] == 1
    assert (await v.http.delete("/api/widget/me")).json()["deleted"] == {"conversations": 0, "leads": 1, "tickets": 1}
    assert (await alice.get("/api/tickets")).json()["total"] == 0


async def test_nothing_is_written_after_a_visitor_deleted_their_data(alice):
    from app.services.chat import add_message
    v = await visit(alice)
    await v.say("Do you rent llamas?")
    db = TenantDB(alice.workspace_id)
    conv = await db.conversations.find_one({})
    await v.http.delete("/api/widget/me")
    await add_message(db, conv, "bot", "an answer that was still being written")
    await drain()  # the unanswered question was still waiting in the queue
    assert await db.messages.count({}) == 0 and await db.gaps.count({}) == 0


async def test_handoff_emails_are_limited_per_address(alice):
    codes = []
    for _ in range(21):
        codes.append((await (await visit(alice)).http.post("/api/widget/handoff", json={})).status_code)
    assert codes == [200] * 20 + [429]


async def test_notification_emails_are_capped(alice, monkeypatch):
    monkeypatch.setattr("app.services.events.NOTICES_PER_HOUR", 2)
    for i in range(4):
        await alice.post("/api/leads", json={"name": "Lee", "email": f"lee{i}@example.com"})
    assert await get_database().jobs.count_documents({"kind": "email", "company_id": alice.workspace_id}) == 2


async def test_website_with_an_impossible_port(alice):
    assert (await alice.put("/api/chatbot", json={"allowed_origins": ["https://shop.example:99999"]})).status_code == 422
    await alice.put("/api/chatbot", json={"allowed_origins": ["https://shop.example"]})
    r = await new_client(headers={"Origin": "https://shop.example:99999"}).post("/api/widget/session", json={"bot_id": await alice.bot_id()})
    assert r.status_code == 403


# ── Billing events that arrive late, twice or out of order ─────────────────
def paid(ws, sub="late_1", status="active", plan="growth", **kw) -> billing.BillingEvent:
    return billing.BillingEvent(f"evt-{time.monotonic_ns()}", ws, f"{sub}-{ws}", status, plan, **kw)


async def test_payment_event_counts_after_a_failure(alice, monkeypatch):
    event, real = paid(alice.workspace_id), TenantDB.update_workspace

    async def broken(*_):
        raise RuntimeError("database is away")
    monkeypatch.setattr(TenantDB, "update_workspace", broken)
    with pytest.raises(RuntimeError):
        await billing.apply_event(event)
    monkeypatch.setattr(TenantDB, "update_workspace", real)
    await billing.apply_event(event)
    assert (await TenantDB(alice.workspace_id).workspace())["plan"] == "growth"


async def test_payment_events_out_of_order(alice):
    ws, state = alice.workspace_id, TenantDB(alice.workspace_id).workspace
    await billing.apply_event(paid(ws))
    await billing.apply_event(paid(ws, ends=True))
    assert (await state())["billing"]["cancel_at_period_end"] is True
    await billing.apply_event(paid(ws, "late_2", plan="starter", ends=False))
    for late in (paid(ws, ends=True), paid(ws, status="past_due"), paid(ws, status="cancelled")):
        await billing.apply_event(late)
        assert (await state())["plan"] == "starter" and (await state())["billing"]["subscription_id"] == f"late_2-{ws}"
    await billing.apply_event(paid(ws, "late_2", status="cancelled"))
    await billing.apply_event(paid(ws, "late_2", plan="starter"))
    assert (await state())["plan"] == "free"
    await billing.apply_event(paid("f" * 24))  # a deleted workspace: noted, not an error


async def test_workspace_with_a_running_subscription_cannot_be_deleted(alice):
    db, body = TenantDB(alice.workspace_id), {"confirm_name": "Alice Bakery"}
    await db.update_workspace({"$set": {"billing": {"subscription_id": "s", "status": "past_due"}}})
    assert (await alice.http.request("DELETE", "/api/workspace", json=body)).status_code == 409
    await db.update_workspace({"$set": {"billing.cancel_at_period_end": True}})
    assert (await alice.http.request("DELETE", "/api/workspace", json=body)).status_code == 200


async def test_stopped_answer_is_generated_again_on_retry(alice):
    v = await visit(alice)
    first = await v.say("hello", client_id="retry-client-1")
    db = TenantDB(alice.workspace_id)
    await db.messages.update_one({"role": "bot"}, {"$set": {"text": "Hel", "stopped": True}})
    again = await v.say("hello", client_id="retry-client-1")
    assert answer(again) == answer(first)


async def test_renamed_source_is_cited_with_its_new_name(alice):
    s = await alice.teach("Do you repair kettles?", "We repair kettles on Fridays.")
    await alice.patch(f"/api/knowledge/sources/{s['id']}", json={"title": "Kettle rules"})
    out = await (await visit(alice)).say("Do you repair kettles?")
    assert next(e for e in out if e["type"] == "sources")["items"][0]["title"] == "Kettle rules"


@pytest.mark.parametrize("when,expected", [
    ("2026-12-26 19:00", True), ("2026-12-26 23:59", True), ("2026-12-27 00:30", True), ("2026-12-27 01:00", False), ("2026-12-27 19:00", False),  # Saturday 18:00 to 01:00, Sunday closed
    ("2026-12-28 09:00", True), ("2026-12-28 18:00", False), ("2026-12-28 00:30", False), ("2026-12-29 12:00", True), ("2026-12-29 23:59", True), ("2026-12-30 00:00", False)])
def test_opening_hours_past_midnight(when, expected):
    from datetime import datetime

    from app.services.chat import is_open
    days = {"mon": {"open": "09:00", "close": "18:00"}, "tue": {"open": "10:00", "close": "24:00"}, "wed": None, "sat": {"open": "18:00", "close": "01:00"}, "sun": None}
    assert is_open(days, datetime.strptime(when, "%Y-%m-%d %H:%M")) is expected


@pytest.mark.parametrize("provider", ["stripe", "razorpay"])
def test_giving_up_on_a_payment_ends_the_plan(monkeypatch, provider):
    s = get_settings()
    for k, v in {"STRIPE_SECRET_KEY": "sk_test_x", "STRIPE_WEBHOOK_SECRET": "w", "RAZORPAY_KEY_ID": "rzp_test_x", "RAZORPAY_KEY_SECRET": "x", "RAZORPAY_WEBHOOK_SECRET": "w"}.items():
        monkeypatch.setattr(s, k, v)
    if provider == "stripe":
        body, ts = stripe_event("w" * 24, "unpaid"), int(time.time())
        head = {"stripe-signature": f"t={ts},v1={hmac.new(b'w', f'{ts}.'.encode() + body, hashlib.sha256).hexdigest()}"}
        event = billing.Stripe().parse_webhook(body, head)
    else:
        body = json.dumps({"event": "subscription.halted", "created_at": 1, "payload": {"subscription": {"entity": {"id": "s", "notes": {}}}}}).encode()
        event = billing.Razorpay().parse_webhook(body, {"x-razorpay-signature": hmac.new(b"w", body, hashlib.sha256).hexdigest()})
    assert event.status == "cancelled"


async def test_weekly_email(alice, monkeypatch):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.services import reports
    await alice.teach("Opening hours?", "We open at 9 am.")
    v = await visit(alice)
    await v.say("opening hours?")
    await v.say("Do you sell kites?")
    await drain()
    db, zone = TenantDB(alice.workspace_id), ZoneInfo("Asia/Kolkata")
    monday = datetime(2026, 12, 28, 9, 5, tzinfo=zone)
    for name in ("conversations", "messages", "gaps"):
        await getattr(db, name).update_many({}, {"$set": {"created_at": monday - timedelta(days=2), "last_asked_at": monday - timedelta(days=2)}})
    await get_database().companies.update_many({"name": {"$ne": "Alice Bakery"}}, {"$set": {"weekly_email_for": "2999-01-01"}})

    clock = {"now": monday - timedelta(minutes=10)}

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return clock["now"].astimezone(tz)
    monkeypatch.setattr(reports, "datetime", Clock)
    mails = lambda: system.recent_emails(alice.email)  # noqa: E731
    for moment, expected in ((clock["now"], 0), (monday, 1), (monday + timedelta(hours=3), 1)):
        clock["now"] = moment
        await reports.schedule_weekly_emails()
        await drain()
        assert len([m for m in await mails() if m["subject"].startswith("Your week")]) == expected, moment
    mail = next(m for m in await mails() if m["subject"].startswith("Your week"))
    assert mail["subject"] == "Your week: 1 conversation" and "21 December to 27 December" in mail["text"] and "- Do you sell kites?" in mail["text"]
    assert "/knowledge?tab=gaps" in mail["text"]
    assert await reports.send_weekly_email(db, "2026-12-14") is False, "a week without visitors is skipped"
    await alice.patch("/api/workspace", json={"notifications": {"weekly": False}})
    await get_database().companies.update_one({"name": "Alice Bakery"}, {"$unset": {"weekly_email_for": ""}})
    assert alice.workspace_id not in [str(w["_id"]) for w in await system.workspaces_for_weekly_email()]
