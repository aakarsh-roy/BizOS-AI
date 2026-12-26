"""Workspace A must not be able to read or change workspace B's data through any route."""

import ast
from pathlib import Path

import pytest
from bson import ObjectId

from app.db.tenant import TenantDB, TenantViolation
from app.jobs.worker import drain
from app.main import app
from tests.conftest import new_client, sign_up, visit

SECRET = "zanzibar-secret"


async def build(owner) -> dict:
    """One of everything, each containing the secret word."""
    ids = {}
    r = await owner.post("/api/knowledge/files", files={"file": (f"{SECRET}.txt", f"The {SECRET} recipe uses nutmeg and cloves.".encode())})
    ids["source_id"] = r.json()["source"]["id"]
    ids["answer_id"] = (await owner.post("/api/knowledge/answers", json={"question": f"What is {SECRET}?", "answer": f"{SECRET} is our recipe"})).json()["source"]["id"]
    ids["ticket_id"] = (await owner.post("/api/tickets", json={"title": SECRET, "description": SECRET})).json()["ticket"]["id"]
    ids["lead_id"] = (await owner.post("/api/leads", json={"name": SECRET, "email": "lead@zanzibar.example"})).json()["lead"]["id"]
    hook = await owner.post("/api/webhooks", json={"url": f"http://127.0.0.1:9/{SECRET}", "events": ["lead.created"]})
    ids["webhook_id"] = hook.json()["webhook"]["id"]
    ids["key_id"] = (await owner.post("/api/api-keys", json={"name": SECRET})).json()["api_key"]["id"]
    ids["invite_id"] = (await owner.post("/api/team/invites", json={"email": f"{SECRET}@example.com", "role": "agent"})).json()["invite"]["id"]
    ids["member_id"] = (await owner.get("/api/team")).json()["members"][0]["id"]
    await drain()
    v = await visit(owner)
    done = (await v.say(f"Do you have {SECRET} umbrellas?"))[-1]
    ids["conversation_id"], ids["message_id"] = v.conversation_id, done["message_id"]
    ids["visitor_id"] = (await owner.get(f"/api/conversations/{v.conversation_id}")).json()["conversation"]["visitor"]["id"]
    await drain()
    ids["gap_id"] = (await owner.get("/api/knowledge/gaps")).json()["items"][0]["id"]
    return ids


# Routes that take another workspace's ID: (method, path, body)
BY_ID = [
    ("GET", "/api/knowledge/sources/{source_id}", None), ("GET", "/api/knowledge/sources/{source_id}/file", None),
    ("PATCH", "/api/knowledge/sources/{source_id}", {"title": "x"}), ("POST", "/api/knowledge/sources/{source_id}/resync", None),
    ("DELETE", "/api/knowledge/sources/{source_id}", None), ("PUT", "/api/knowledge/answers/{answer_id}", {"question": "abc", "answer": "x"}),
    ("POST", "/api/knowledge/gaps/{gap_id}/answer", {"question": "abc", "answer": "x"}), ("POST", "/api/knowledge/gaps/{gap_id}/dismiss", None),
    ("GET", "/api/conversations/{conversation_id}", None), ("GET", "/api/conversations/{conversation_id}/messages", None),
    ("POST", "/api/conversations/{conversation_id}/takeover", None), ("POST", "/api/conversations/{conversation_id}/handback", None),
    ("POST", "/api/conversations/{conversation_id}/close", None), ("POST", "/api/conversations/{conversation_id}/reopen", None),
    ("POST", "/api/conversations/{conversation_id}/reply", {"text": "x"}), ("PATCH", "/api/conversations/{conversation_id}", {"assignee_id": None}),
    ("DELETE", "/api/conversations/{conversation_id}", None), ("POST", "/api/chat/test", {"message": "hi", "conversation_id": "{conversation_id}"}),
    ("GET", "/api/tickets/{ticket_id}", None), ("PATCH", "/api/tickets/{ticket_id}", {"title": "xx"}), ("DELETE", "/api/tickets/{ticket_id}", None),
    ("POST", "/api/tickets/{ticket_id}/notes", {"text": "x"}), ("GET", "/api/leads/{lead_id}", None), ("PATCH", "/api/leads/{lead_id}", {"name": "x"}),
    ("DELETE", "/api/leads/{lead_id}", None), ("POST", "/api/leads/{lead_id}/notes", {"text": "x"}),
    ("DELETE", "/api/team/invites/{invite_id}", None), ("PATCH", "/api/team/members/{member_id}", {"role": "agent"}), ("DELETE", "/api/team/members/{member_id}", None),
    ("PATCH", "/api/webhooks/{webhook_id}", {"active": False}), ("DELETE", "/api/webhooks/{webhook_id}", None), ("POST", "/api/webhooks/{webhook_id}/test", None),
    ("GET", "/api/webhooks/{webhook_id}/deliveries", None), ("DELETE", "/api/api-keys/{key_id}", None), ("GET", "/api/privacy/visitors/{visitor_id}/export", None),
]
# Succeeds without finding anything, so the effect is checked instead of the status.
SILENT = [("DELETE", "/api/privacy/visitors/{visitor_id}", None)]
# Routes that return the caller's own workspace: the other workspace's secret must not appear.
OWN = [
    "/api/auth/me", "/api/workspace", "/api/workspace/setup", "/api/team", "/api/audit-log", "/api/chatbot", "/api/chatbot/install", "/api/knowledge/sources", "/api/knowledge/gaps",
    "/api/conversations", "/api/tickets", "/api/tickets/export.csv", "/api/leads", "/api/leads/export.csv", "/api/analytics", "/api/analytics/export.csv", "/api/webhooks",
    "/api/api-keys", "/api/billing", "/api/privacy/visitors",
]
# Write only to the caller's own workspace and take no ID.
OWN_WRITES = {
    "PATCH /api/auth/me", "POST /api/auth/change-password", "POST /api/auth/resend-verification", "POST /api/workspace", "PATCH /api/workspace", "DELETE /api/workspace",
    "POST /api/workspace/setup/dismiss", "POST /api/team/invites", "PUT /api/chatbot", "POST /api/chatbot/logo", "DELETE /api/chatbot/logo", "POST /api/knowledge/files",
    "POST /api/knowledge/websites", "POST /api/knowledge/answers", "POST /api/tickets", "POST /api/leads", "POST /api/webhooks", "POST /api/api-keys", "POST /api/billing/checkout",
    "POST /api/billing/test-complete", "POST /api/billing/cancel",
}
# No workspace data, or access decided by a signed token, an API key or the operator role. Each has its own test in this suite.
ELSEWHERE = {
    "POST /api/auth/register", "POST /api/auth/login", "POST /api/auth/refresh", "POST /api/auth/logout", "POST /api/auth/verify-email", "POST /api/auth/forgot-password",
    "POST /api/auth/reset-password", "GET /api/auth/invite/{token}", "POST /api/auth/accept-invite", "GET /api/public/brand", "GET /api/public/logo/{file_id}",
    "GET /api/health/live", "GET /api/health/ready", "GET /api/admin/workspaces", "PATCH /api/admin/workspaces/{workspace_id}", "POST /api/billing/webhook/{provider}",
    "POST /api/widget/session", "POST /api/widget/chat", "GET /api/widget/messages", "POST /api/widget/feedback", "POST /api/widget/handoff", "POST /api/widget/contact",
    "POST /api/widget/reset", "DELETE /api/widget/me", "POST /api/v1/answers", "GET /api/v1/leads", "POST /api/v1/leads", "GET /api/v1/tickets", "POST /api/v1/tickets",
}


def all_routes() -> set[str]:
    return {f"{method.upper()} {path}" for path, methods in app.openapi()["paths"].items() for method in methods}


def test_every_route_is_in_the_matrix():
    normal = lambda p: p.replace("{answer_id}", "{source_id}")  # noqa: E731
    covered = {f"{m} {normal(p)}" for m, p, _ in BY_ID + SILENT} | {f"GET {p}" for p in OWN} | OWN_WRITES | ELSEWHERE
    assert all_routes() - covered == set(), "New route without an isolation test"
    assert covered - all_routes() == set(), "Matrix lists a route that no longer exists"


@pytest.fixture(scope="module")
async def victim():
    owner = await sign_up("Victim", "Victim Spices")
    return owner, await build(owner)


def fill(value, ids):
    if isinstance(value, dict):
        return {k: fill(v, ids) for k, v in value.items()}
    return value.format(**ids) if isinstance(value, str) else value


async def snapshot(ids) -> dict:
    from app.db.client import get_database
    db = get_database()
    return {n: await db[n].find({"company_id": ids["workspace"]}, {"embedding": 0, "updated_at": 0}).sort("_id", 1).to_list()
            for n in ("documents", "document_chunks", "tickets", "leads", "conversations", "messages", "webhooks", "api_keys", "invites", "users", "knowledge_gaps", "chatbots", "visitors")}


@pytest.mark.parametrize("method,path,body", BY_ID + SILENT, ids=lambda v: v if isinstance(v, str) else "")
async def test_other_workspace_is_out_of_reach(victim, method, path, body):
    owner, ids = victim
    ids["workspace"] = owner.workspace_id
    attacker = await sign_up("Mallory", "Mallory Ltd")
    before = await snapshot(ids)
    r = await attacker.http.request(method, fill(path, ids), json=fill(body, ids) if body else None)
    if (method, path, body) not in SILENT:
        assert r.status_code == 404, f"{r.status_code} {r.text}"
    assert SECRET not in r.text
    assert await snapshot(ids) == before


@pytest.mark.parametrize("path", OWN)
async def test_lists_contain_only_own_data(victim, path):
    attacker = await sign_up("Mallory", "Mallory Ltd")
    r = await attacker.get(path)
    assert r.status_code == 200, r.text
    assert SECRET not in r.text and victim[0].workspace_id not in r.text
    if path in ("/api/tickets", "/api/leads", "/api/conversations", "/api/knowledge/sources"):
        assert (await attacker.get(path, params={"q": SECRET})).json()["total"] == 0
        assert (await victim[0].get(path, params={"q": SECRET})).json()["total"] >= 1


@pytest.mark.parametrize("route", sorted(all_routes() - ELSEWHERE))
async def test_every_dashboard_route_needs_a_session(client, route):
    method, path = route.split(" ")
    r = await client.request(method, path.replace("{", "").replace("}", ""))
    assert r.status_code == 401, f"{route}: {r.status_code}"


async def test_bot_never_answers_from_another_workspace(victim):
    attacker = await sign_up("Mallory", "Mallory Ltd")
    await attacker.teach("What are your hours?", "Open 9 to 5")
    v = await visit(attacker)
    for q in (f"What is {SECRET}?", "Which spices are in the recipe? nutmeg cloves"):
        out = await v.say(q)
        assert "recipe uses" not in str(out) and "our recipe" not in str(out)
        assert out[-1]["answered"] is False


async def test_retrieval_is_scoped(victim):
    from app.knowledge.retrieve import retrieve
    attacker = await sign_up("Mallory", "Mallory Ltd")
    assert await retrieve(TenantDB(attacker.workspace_id), [SECRET, "nutmeg cloves recipe"]) == []
    assert await retrieve(TenantDB(victim[0].workspace_id), [SECRET])


async def test_atlas_vector_search_carries_the_workspace_filter(victim, monkeypatch):
    """The filter must sit inside $vectorSearch: filtering afterwards would search everyone's data."""
    seen = []

    class Fake:
        async def aggregate(self, pipeline):
            seen.append(pipeline)

            class Cursor:
                async def to_list(self):
                    return []
            return Cursor()

    db = TenantDB(victim[0].workspace_id)
    db.chunks._c = Fake()
    await db.chunks.vector_search("vector_index", [0.1], 5, {}, {"content": 1})
    stage = seen[0][0]["$vectorSearch"]
    assert stage["filter"]["company_id"] == {"$eq": victim[0].workspace_id}
    with pytest.raises(TenantViolation):
        await db.chunks.vector_search("vector_index", [0.1], 5, {"company_id": "x"}, {})


async def test_widget_token_is_bound_to_workspace_and_visitor(victim, bob):
    owner, ids = victim
    stranger = await visit(owner)
    other_shop = await visit(bob)
    for v in (stranger, other_shop):
        assert (await v.http.get("/api/widget/messages", params={"conversation_id": ids["conversation_id"]})).status_code == 404
        assert (await v.http.post("/api/widget/feedback", json={"message_id": ids["message_id"], "rating": "down"})).status_code == 404
        assert (await v.http.post("/api/widget/handoff", json={"conversation_id": ids["conversation_id"]})).status_code == 404
        r = await v.http.post("/api/widget/chat", json={"message": "hi", "client_id": "client-9999", "conversation_id": ids["conversation_id"]})
        assert r.status_code == 404
        r = await v.http.post("/api/widget/contact", json={"name": "x", "email": "x@example.com", "message": "x", "conversation_id": ids["conversation_id"]})
        assert r.status_code == 404
    # A resume token from one shop does not resume a visitor at another shop.
    again = await other_shop.start(resume_token=stranger.session["resume_token"])
    assert again["conversation"] is None


async def test_tokens_cannot_be_swapped(victim):
    """A widget token is not a dashboard session, and the other way round."""
    v = await visit(victim[0])
    async with new_client(cookies={"bz_access": v.session["token"]}) as c:
        assert (await c.get("/api/leads")).status_code == 401
    access = victim[0].http.cookies["bz_access"]
    async with new_client(headers={"Authorization": f"Bearer {access}"}) as c:
        assert (await c.post("/api/widget/chat", json={"message": "hi", "client_id": "client-1234"})).status_code == 401
    async with new_client(headers={"Authorization": f"Bearer {v.session['resume_token']}"}) as c:
        assert (await c.post("/api/widget/chat", json={"message": "hi", "client_id": "client-1234"})).status_code == 401


async def test_api_key_reaches_only_its_workspace(victim, bob):
    key = (await bob.post("/api/api-keys", json={"name": "k"})).json()["key"]
    async with new_client(headers={"Authorization": f"Bearer {key}"}) as c:
        assert (await c.get("/api/v1/leads")).json()["total"] == 0
        assert (await c.get("/api/v1/tickets")).json()["total"] == 0
        assert (await c.post("/api/v1/leads", json={"name": "Z", "email": "z@example.com"})).status_code == 201
        assert (await c.post("/api/v1/tickets", json={"title": "Zed", "description": "Zed"})).status_code == 201
        r = await c.post("/api/v1/answers", json={"question": f"What is {SECRET}?"})
        assert r.json()["answered"] is False and "our recipe" not in r.text
    assert (await victim[0].get("/api/leads")).json()["total"] == 1
    async with new_client(headers={"Authorization": "Bearer bk_wrong"}) as c:
        for method, path in (("GET", "leads"), ("POST", "leads"), ("GET", "tickets"), ("POST", "tickets"), ("POST", "answers")):
            r = await c.request(method, f"/api/v1/{path}", json={"name": "Z", "email": "z@example.com", "title": "Zed", "description": "Zed", "question": "why"} if method == "POST" else None)
            assert r.status_code == 401


async def test_operator_routes_need_the_operator(victim, bob):
    assert (await bob.get("/api/admin/workspaces")).status_code == 403
    assert (await bob.patch(f"/api/admin/workspaces/{victim[0].workspace_id}", json={"plan": "free"})).status_code == 403
    # Knowing the operator's address is not enough: it must be verified.
    operator = await sign_up("Op", None, "operator@example.com")
    assert (await operator.get("/api/admin/workspaces")).status_code == 403
    from app.db.client import get_database
    await get_database().users.update_one({"email": "operator@example.com"}, {"$set": {"email_verified": True}})
    assert (await operator.get("/api/admin/workspaces")).status_code == 200
    assert (await operator.patch(f"/api/admin/workspaces/{victim[0].workspace_id}", json={"plan": "unlimited"})).status_code == 200


# ── The data layer itself ──────────────────────────────────────────────────
@pytest.mark.parametrize("query", [{"company_id": "x"}, {"$or": [{"company_id": "x"}]}, {"a": {"$elemMatch": {"company_id": 1}}}])
async def test_queries_may_not_name_a_workspace(victim, query):
    db = TenantDB(victim[0].workspace_id)
    with pytest.raises(TenantViolation):
        await db.tickets.find_one(query)


async def test_tenant_layer_refuses_escapes(victim):
    db = TenantDB(victim[0].workspace_id)
    for call in (lambda: db.tickets.insert({"company_id": str(ObjectId())}), lambda: db.tickets.update_one({}, {"$set": {"company_id": "x"}}),
                 lambda: db.tickets.update_one({}, {"title": "replace"}), lambda: db.tickets.aggregate([{"$lookup": {"from": "leads"}}]),
                 lambda: db.tickets.aggregate([{"$unionWith": "leads"}]), lambda: db.tickets.aggregate([{"$out": "x"}])):
        with pytest.raises(TenantViolation):
            await call()
    for bad in ("", None, "nope"):
        with pytest.raises(TenantViolation):
            TenantDB(bad)


def test_only_the_data_layer_opens_the_database():
    root = Path(__file__).parent.parent / "app"
    offenders = []
    for file in root.rglob("*.py"):
        if file.parent.name == "db":
            continue
        for node in ast.walk(ast.parse(file.read_text())):
            names = [a.name for a in node.names] if isinstance(node, ast.ImportFrom | ast.Import) else []
            if "get_database" in names or any(n.startswith("pymongo") and "errors" not in n for n in names) or (
                    isinstance(node, ast.ImportFrom) and (node.module or "").startswith("pymongo") and node.module != "pymongo.errors"):
                offenders.append(str(file.relative_to(root)))
    assert offenders == []
