import asyncio
from datetime import timedelta

import pytest

from app.db import system
from app.db.client import get_database
from app.db.tenant import now
from app.jobs.worker import drain
from tests.conftest import PASSWORD, add_member, new_client, sign_up


async def link_from_email(to: str, word: str) -> str:
    await drain()
    mail = next(m for m in await system.recent_emails(to) if word in m["subject"].lower())
    return mail["text"].split("token=")[1].split()[0]


async def test_sign_up_sets_safe_cookies(client):
    r = await client.post("/api/auth/register", json={"name": "A", "email": "Cookie@Example.com", "password": PASSWORD})
    assert r.status_code == 201 and r.json()["user"]["email"] == "cookie@example.com"
    cookies = r.headers.get_list("set-cookie")
    assert all("HttpOnly" in c and "SameSite=lax" in c for c in cookies)
    assert "Path=/api/auth" in next(c for c in cookies if c.startswith("bz_refresh"))
    assert "token" not in r.text and "password" not in r.text


@pytest.mark.parametrize("body,field", [({"email": "nope"}, "email"), ({"password": "short"}, "password"), ({"password": "aaaaaaaaaaaa"}, "password"),
                                        ({"name": ""}, "name"), ({"name": "<b>x"}, "name"), ({"role": "owner"}, "role")])
async def test_sign_up_checks_input(client, body, field):
    r = await client.post("/api/auth/register", json={"name": "A", "email": "a1@example.com", "password": PASSWORD} | body)
    assert r.status_code == 422 and field in r.json()["error"]["fields"]


async def test_same_email_twice(client, alice):
    r = await client.post("/api/auth/register", json={"name": "A", "email": alice.email.upper(), "password": PASSWORD})
    assert r.status_code == 409


async def test_login_errors_do_not_reveal_accounts(client, alice):
    wrong = await client.post("/api/auth/login", json={"email": alice.email, "password": "wrong-password"})
    missing = await client.post("/api/auth/login", json={"email": "missing@example.com", "password": "wrong-password"})
    assert wrong.status_code == missing.status_code == 401
    assert wrong.json()["error"] == missing.json()["error"]


async def _full_window():
    """These tests count within one 15-minute window. Do not start in its last seconds."""
    left = 900 - int(now().timestamp()) % 900
    if left < 15:
        await asyncio.sleep(left + 1)


async def test_login_is_throttled_per_person(client, alice):
    await _full_window()
    for _ in range(8):
        assert (await client.post("/api/auth/login", json={"email": alice.email, "password": "wrong-password"})).status_code == 401
    r = await client.post("/api/auth/login", json={"email": alice.email, "password": PASSWORD})
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    # Someone at another address is not locked out by the attacker.
    r = await client.post("/api/auth/login", json={"email": alice.email, "password": PASSWORD}, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r.status_code == 200


async def test_forged_forwarded_header_does_not_reset_the_limit(client, alice):
    await _full_window()
    codes = [(await client.post("/api/auth/login", json={"email": alice.email, "password": "wrong-password"},
                                headers={"X-Forwarded-For": f"1.1.1.{i}, 7.7.7.7"})).status_code for i in range(9)]
    assert codes[-1] == 429


async def test_refresh_rotates_and_detects_reuse(alice):
    old = alice.http.cookies["bz_refresh"]
    assert (await alice.post("/api/auth/refresh")).status_code == 200
    new = alice.http.cookies["bz_refresh"]
    assert new != old
    async with new_client(cookies={"bz_refresh": old}) as thief:
        # Within seconds this is another tab: it gets access, but no new refresh token.
        r = await thief.post("/api/auth/refresh")
        assert r.status_code == 200 and "bz_refresh" not in r.headers.get("set-cookie", "")
    await get_database().sessions.update_many({}, {"$set": {"rotated_at": now() - timedelta(minutes=5)}})
    async with new_client(cookies={"bz_refresh": old}) as thief:
        assert (await thief.post("/api/auth/refresh")).status_code == 401
    # The copied token ended the whole session, including the thief's and the owner's.
    assert (await alice.get("/api/auth/me")).status_code == 401
    assert (await alice.post("/api/auth/refresh")).status_code == 401


async def test_logout_ends_the_session_on_the_server(alice):
    access = alice.http.cookies["bz_access"]
    assert (await alice.post("/api/auth/logout")).status_code == 200
    async with new_client(cookies={"bz_access": access}) as c:
        assert (await c.get("/api/auth/me")).status_code == 401


async def test_expired_and_forged_tokens(alice):
    import jwt

    from app.core.security import issue_token, read_token
    claims = read_token("access", alice.http.cookies["bz_access"])
    base = {"sub": claims["sub"], "sid": claims["sid"]}
    expired = issue_token("access", base, timedelta(seconds=-5))
    forged = jwt.encode(base | {"aud": "access", "exp": 9999999999}, "another-secret-another-secret-32", algorithm="HS256")
    unsigned = jwt.encode(base | {"aud": "access", "exp": 9999999999}, None, algorithm="none")
    for token in (expired, forged, unsigned, "x.y.z"):
        async with new_client(cookies={"bz_access": token}) as c:
            r = await c.get("/api/auth/me")
            assert r.status_code == 401 and r.json()["error"]["code"] == "session_expired"


async def test_verify_email_once(alice, monkeypatch):
    from app.core.config import get_settings
    assert (await alice.get("/api/auth/me")).json()["user"]["email_verified"] is True, "nobody is asked while no email can be sent"
    monkeypatch.setattr(get_settings(), "REQUIRE_EMAIL_VERIFICATION", True)
    assert (await alice.get("/api/auth/me")).json()["user"]["email_verified"] is False
    token = await link_from_email(alice.email, "confirm")
    assert (await alice.post("/api/auth/verify-email", json={"token": token})).status_code == 200
    assert (await alice.get("/api/auth/me")).json()["user"]["email_verified"] is True
    assert (await alice.post("/api/auth/verify-email", json={"token": token})).status_code == 400


async def test_unverified_people_can_look_but_not_change_when_required(alice, monkeypatch):
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), "REQUIRE_EMAIL_VERIFICATION", True)
    assert (await alice.get("/api/leads")).status_code == 200
    r = await alice.post("/api/leads", json={"name": "x", "email": "x@example.com"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "email_unverified"


async def test_password_reset(client, alice):
    assert (await client.post("/api/auth/forgot-password", json={"email": alice.email})).json() == {"ok": True}
    assert (await client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})).json() == {"ok": True}
    token = await link_from_email(alice.email, "reset")
    assert (await client.post("/api/auth/reset-password", json={"token": token, "password": "brand-new-pass-2"})).status_code == 200
    assert (await alice.get("/api/auth/me")).status_code == 401, "old sessions must end"
    assert (await client.post("/api/auth/login", json={"email": alice.email, "password": PASSWORD})).status_code == 401
    assert (await client.post("/api/auth/login", json={"email": alice.email, "password": "brand-new-pass-2"})).status_code == 200
    assert (await client.post("/api/auth/reset-password", json={"token": token, "password": "brand-new-pass-3"})).status_code == 400


async def test_change_password_keeps_only_this_session(alice):
    async with new_client() as other:
        await other.post("/api/auth/login", json={"email": alice.email, "password": PASSWORD})
        assert (await alice.post("/api/auth/change-password", json={"current_password": "nope", "new_password": "brand-new-pass-2"})).status_code == 422
        assert (await alice.post("/api/auth/change-password", json={"current_password": PASSWORD, "new_password": "brand-new-pass-2"})).status_code == 200
        assert (await other.get("/api/auth/me")).status_code == 401
        assert (await alice.get("/api/auth/me")).status_code == 200


async def test_team_roles(alice):
    agent, admin = await add_member(alice, "agent"), await add_member(alice, "admin")
    for method, path, body in (("PUT", "/api/chatbot", {"name": "x"}), ("POST", "/api/knowledge/answers", {"question": "abc", "answer": "x"}), ("GET", "/api/webhooks", None),
                               ("POST", "/api/team/invites", {"email": "z@example.com", "role": "agent"}), ("PATCH", "/api/workspace", {"name": "x"}), ("GET", "/api/audit-log", None),
                               ("GET", "/api/billing", None), ("GET", "/api/privacy/visitors", None), ("DELETE", "/api/workspace", {"confirm_name": "Alice Bakery"})):
        assert (await agent.http.request(method, path, json=body)).status_code == 403, path
    assert (await agent.get("/api/leads")).status_code == 200
    assert (await admin.put("/api/chatbot", json={"name": "Helper"})).status_code == 200
    assert (await admin.http.request("DELETE", "/api/workspace", json={"confirm_name": "Alice Bakery"})).status_code == 403
    members = {m["role"]: m["id"] for m in (await alice.get("/api/team")).json()["members"]}
    assert (await admin.delete(f"/api/team/members/{members['owner']}")).status_code == 403
    assert (await admin.patch(f"/api/team/members/{members['owner']}", json={"role": "agent"})).status_code == 403
    assert (await alice.patch(f"/api/team/members/{members['agent']}", json={"role": "owner"})).status_code == 422
    assert (await alice.delete(f"/api/team/members/{members['agent']}")).status_code == 200
    assert (await agent.get("/api/leads")).status_code == 401, "a removed person loses access at once"
    log = (await alice.get("/api/audit-log")).json()["items"]
    assert {"team.invited", "team.joined", "team.removed", "chatbot.updated"} <= {e["action"] for e in log}


async def test_invite_is_single_use(client, alice):
    r = await alice.post("/api/team/invites", json={"email": "once@example.com", "role": "agent"})
    token = r.json()["invite_url"].split("token=")[1]
    view = (await client.get(f"/api/auth/invite/{token}")).json()
    assert view["workspace_name"] == "Alice Bakery" and view["role"] == "agent"
    body = {"token": token, "name": "N", "password": PASSWORD}
    assert (await client.post("/api/auth/accept-invite", json=body)).status_code == 200
    assert (await client.post("/api/auth/accept-invite", json=body)).status_code == 400
    assert (await client.get("/api/auth/invite/not-a-real-token-at-all")).status_code == 400


async def test_one_workspace_per_person(alice):
    assert (await alice.post("/api/workspace", json={"name": "Second"})).status_code == 409


async def test_delete_workspace_removes_everything(client):
    p = await sign_up("Gone", "Gone Ltd")
    await p.post("/api/tickets", json={"title": "aa", "description": "bb"})
    await p.post("/api/knowledge/files", files={"file": ("a.txt", b"some text that is long enough to read")})
    await drain()
    assert (await p.http.request("DELETE", "/api/workspace", json={"confirm_name": "wrong"})).status_code == 422
    assert (await p.http.request("DELETE", "/api/workspace", json={"confirm_name": "Gone Ltd"})).status_code == 200
    db = get_database()
    for name in await db.list_collection_names():
        assert await db[name].count_documents({"company_id": p.workspace_id}) == 0, name
    assert (await p.get("/api/auth/me")).json()["workspace"] is None


async def test_guesses_sent_at_once_are_limited_too(client, alice):
    async def guess(i):
        return (await client.post("/api/auth/login", json={"email": alice.email, "password": f"wrong-password-{i}"})).status_code
    codes = await asyncio.gather(*(guess(i) for i in range(25)))
    assert codes.count(401) == 8 and codes.count(429) == 17


async def test_successful_sign_ins_do_not_use_up_the_limits(client, alice):
    for _ in range(12):
        assert (await client.post("/api/auth/login", json={"email": alice.email, "password": PASSWORD})).status_code == 200
    counters = await get_database().rate_limits.find({"_id": {"$regex": "^login"}}).to_list()
    assert all(c["n"] == 0 for c in counters)


async def test_reset_ends_the_sign_in_block(client, alice):
    for _ in range(9):
        await client.post("/api/auth/login", json={"email": alice.email, "password": "wrong-password"})
    await client.post("/api/auth/forgot-password", json={"email": alice.email})
    token = await link_from_email(alice.email, "reset")
    assert (await client.post("/api/auth/reset-password", json={"token": token, "password": "another-horse-2"})).status_code == 200
    assert (await client.post("/api/auth/login", json={"email": alice.email, "password": "another-horse-2"})).status_code == 200


async def test_inviter_cannot_become_operator_with_the_shared_link(client, alice):
    """Anyone can own a workspace, invite the operator's address and open the link themselves. That proves nothing."""
    url = (await alice.post("/api/team/invites", json={"email": "operator@example.com", "role": "agent"})).json()["invite_url"]
    emailed = await link_from_email("operator@example.com", "invited")
    r = await client.post("/api/auth/accept-invite", json={"token": url.split("token=")[1], "name": "Mallory", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["user"]["is_superadmin"] is False
    assert (await system.user_by_email("operator@example.com"))["email_verified"] is False
    assert (await client.get("/api/admin/workspaces")).status_code == 403
    assert (await client.post("/api/auth/accept-invite", json={"token": emailed, "name": "x", "password": PASSWORD})).status_code == 400
    await get_database().users.delete_one({"email": "operator@example.com"})


async def test_emailed_invitation_confirms_the_address(client, alice):
    await alice.post("/api/team/invites", json={"email": "mailed@example.com", "role": "agent"})
    token = await link_from_email("mailed@example.com", "invited")
    r = await client.post("/api/auth/accept-invite", json={"token": token, "name": "M", "password": PASSWORD})
    assert r.status_code == 200 and (await system.user_by_email("mailed@example.com"))["email_verified"] is True


async def test_one_time_links_do_not_stay_in_finished_jobs(client, alice):
    await client.post("/api/auth/forgot-password", json={"email": alice.email})
    await drain()
    jobs = await get_database().jobs.find({"kind": "email", "status": "done"}).to_list()
    assert jobs and not [j for j in jobs if "payload" in j]
