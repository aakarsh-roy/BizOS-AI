"""Webhooks, API keys, billing, privacy and the operator panel."""

import json
import secrets
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import Field, field_validator

from app.api.auth import Body
from app.api.deps import Ctx, Page, member, paging, superadmin
from app.api.workspace import clean_url
from app.core.config import get_settings
from app.core.errors import ApiError, NotFound
from app.core.ratelimit import limit
from app.core.safe_http import BlockedAddress, FetchError, check_url
from app.core.security import digest
from app.db import system
from app.db.tenant import TenantDB, now, text_search
from app.services import billing, usage
from app.services.audit import record
from app.services.events import EVENT_TYPES, queue_delivery
from app.services.plans import PLANS, plan_of
from app.services.privacy import delete_visitor, export_visitor

router = APIRouter()
Event = Literal["lead.created", "ticket.created", "ticket.updated", "handoff.requested", "conversation.closed"]


# ── Webhooks ───────────────────────────────────────────────────────────────
class NewWebhook(Body):
    url: str = Field(max_length=500)
    events: list[Event] = Field(min_length=1, max_length=10)
    _url = field_validator("url")(clean_url)


class EditWebhook(Body):
    url: str | None = Field(None, max_length=500)
    events: list[Event] | None = Field(None, min_length=1, max_length=10)
    active: bool | None = None
    _url = field_validator("url")(clean_url)


def hook_view(h: dict) -> dict:
    return {"id": str(h["_id"]), "url": h["url"], "events": h["events"], "active": h["active"], "created_at": h["created_at"], "last_status": h.get("last_status")}


async def _check_hook(url: str) -> None:
    try:
        await check_url(url)
    except (BlockedAddress, FetchError) as exc:
        raise ApiError(str(exc), code="invalid_input", status=422, fields={"url": str(exc)}) from None


@router.get("/webhooks", tags=["webhooks"])
async def list_webhooks(ctx: Ctx = Depends(member("admin"))):
    return {"items": [hook_view(h) async for h in ctx.db.webhooks.find({}).sort("created_at", -1)], "event_types": EVENT_TYPES}


@router.post("/webhooks", status_code=201, tags=["webhooks"])
async def add_webhook(body: NewWebhook, ctx: Ctx = Depends(member("admin"))):
    if await ctx.db.webhooks.count({}) >= 10:
        raise ApiError("You can have up to 10 connections.")
    await usage.check_room(ctx.db, "integrations")
    await _check_hook(body.url)
    secret = f"whsec_{secrets.token_urlsafe(24)}"
    doc = {"url": body.url, "events": list(dict.fromkeys(body.events)), "active": True, "secret": secret, "last_status": None, "created_at": now()}
    doc["_id"] = await ctx.db.webhooks.insert(doc)
    await record(ctx.db, ctx.user, "webhook.created", f"Connected {body.url}")
    return {"webhook": hook_view(doc), "secret": secret}


@router.patch("/webhooks/{webhook_id}", tags=["webhooks"])
async def edit_webhook(webhook_id: str, body: EditWebhook, ctx: Ctx = Depends(member("admin"))):
    changes = body.model_dump(exclude_none=True)
    if "url" in changes:
        await _check_hook(changes["url"])
    doc = await ctx.db.webhooks.update_by_id(webhook_id, {"$set": changes | {"updated_at": now()}}, "This connection")
    await record(ctx.db, ctx.user, "webhook.updated", f"Changed the connection {doc['url']}")
    return {"webhook": hook_view(doc)}


@router.delete("/webhooks/{webhook_id}", tags=["webhooks"])
async def delete_webhook(webhook_id: str, ctx: Ctx = Depends(member("admin"))):
    doc = await ctx.db.webhooks.get(webhook_id, "This connection")
    await ctx.db.webhooks.delete_one({"_id": doc["_id"]})
    await record(ctx.db, ctx.user, "webhook.deleted", f"Disconnected {doc['url']}")
    return {"ok": True}


@router.post("/webhooks/{webhook_id}/test", tags=["webhooks"])
async def test_webhook(webhook_id: str, ctx: Ctx = Depends(member("admin"))):
    await limit("webhook-test", ctx.db.workspace_id, 10)
    hook = await ctx.db.webhooks.get(webhook_id, "This connection")
    return {"delivery_id": await queue_delivery(ctx.db, hook, "test", {"message": "This is a test event."})}


@router.get("/webhooks/{webhook_id}/deliveries", tags=["webhooks"])
async def deliveries(webhook_id: str, ctx: Ctx = Depends(member("admin")), page: Page = Depends(paging)):
    await ctx.db.webhooks.get(webhook_id, "This connection")
    query = {"webhook_id": webhook_id}
    rows = await ctx.db.deliveries.find(query, {"payload": 0}).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    return page.wrap([{"id": str(d["_id"]), "event": d["event"], "status": d["status"], "attempts": d["attempts"], "response_status": d["response_status"],
                       "error": d["error"], "created_at": d["created_at"]} for d in rows], await ctx.db.deliveries.count(query))


# ── API keys ───────────────────────────────────────────────────────────────
class NewKey(Body):
    name: str = Field(min_length=1, max_length=80)


def key_view(k: dict) -> dict:
    return {"id": str(k["_id"]), "name": k["name"], "prefix": k["prefix"], "created_at": k["created_at"], "last_used_at": k.get("last_used_at")}


@router.get("/api-keys", tags=["api keys"])
async def list_keys(ctx: Ctx = Depends(member("admin"))):
    return {"items": [key_view(k) async for k in ctx.db.api_keys.find({}).sort("created_at", -1)]}


@router.post("/api-keys", status_code=201, tags=["api keys"])
async def add_key(body: NewKey, ctx: Ctx = Depends(member("admin"))):
    if await ctx.db.api_keys.count({}) >= 10:
        raise ApiError("You can have up to 10 keys. Delete one you no longer use.")
    await usage.check_room(ctx.db, "integrations")
    key = f"bk_{secrets.token_urlsafe(32)}"
    doc = {"name": body.name, "prefix": key[:9], "key_hash": digest(key), "created_at": now(), "last_used_at": None}
    doc["_id"] = await ctx.db.api_keys.insert(doc)
    await record(ctx.db, ctx.user, "api_key.created", f"Created the key {body.name}")
    return {"api_key": key_view(doc), "key": key}


@router.delete("/api-keys/{key_id}", tags=["api keys"])
async def delete_key(key_id: str, ctx: Ctx = Depends(member("admin"))):
    doc = await ctx.db.api_keys.get(key_id, "This key")
    await ctx.db.api_keys.delete_one({"_id": doc["_id"]})
    await record(ctx.db, ctx.user, "api_key.deleted", f"Deleted the key {doc['name']}")
    return {"ok": True}


# ── Billing ────────────────────────────────────────────────────────────────
class PlanChoice(Body):
    plan: str = Field(max_length=40)


@router.get("/billing", tags=["billing"])
async def billing_status(ctx: Ctx = Depends(member("admin"))):
    s, workspace = get_settings(), await ctx.db.workspace()
    plan, used = plan_of(workspace), await usage.current(ctx.db)
    info = workspace.get("billing") or {}
    start, end = usage.period_bounds()
    enabled = s.BILLING_PROVIDER != "disabled"
    return {"enabled": enabled, "provider": s.BILLING_PROVIDER, "test_mode": billing.get_provider().test_mode if enabled else False, "plan": plan.id,
            "status": info.get("status") or "active", "cancel_at_period_end": bool(info.get("cancel_at_period_end")), "renews_at": info.get("renews_at"),
            "usage": {"ai_replies": used.get("ai_replies", 0), "limit": plan.ai_replies or None, "period_start": start, "period_end": end},
            "plans": [p.public_view() for p in PLANS.values() if p.public] if enabled else [plan.public_view()]}


def _paid_plan(plan: str) -> str:
    if plan not in PLANS or not PLANS[plan].public or plan == "free":
        raise ApiError("Choose one of the listed plans.", code="invalid_input", status=422, fields={"plan": "Not available."})
    return plan


@router.post("/billing/checkout", tags=["billing"])
async def checkout(body: PlanChoice, ctx: Ctx = Depends(member("owner"))):
    provider, plan = billing.get_provider(), _paid_plan(body.plan)
    info = (await ctx.db.workspace()).get("billing") or {}
    if provider.name != "test" and info.get("status") == "active" and info.get("subscription_id") and not info.get("cancel_at_period_end"):
        raise ApiError("You already have a paid plan. Cancel it first, then choose the new one.", code="conflict", status=409)
    return {"url": await provider.checkout(ctx.db.workspace_id, plan, ctx.user["email"])}


@router.post("/billing/test-complete", tags=["billing"])
async def complete_test_checkout(body: PlanChoice, ctx: Ctx = Depends(member("owner"))):
    """The local test checkout. Refused unless the test provider is configured."""
    if billing.get_provider().name != "test" or get_settings().is_production:
        raise NotFound("This page")
    await billing.apply_event(billing.BillingEvent(f"test-{secrets.token_hex(8)}", ctx.db.workspace_id, f"test_{ctx.db.workspace_id}", "active", _paid_plan(body.plan),
                                                   now() + timedelta(days=30)))
    return {"ok": True}


@router.post("/billing/cancel", tags=["billing"])
async def cancel(ctx: Ctx = Depends(member("owner"))):
    provider, info = billing.get_provider(), (await ctx.db.workspace()).get("billing") or {}
    if not info.get("subscription_id") or info.get("status") == "cancelled":
        raise ApiError("There is no paid plan to cancel.")
    await provider.cancel(info["subscription_id"])
    if provider.name == "test":
        await billing.apply_event(billing.BillingEvent(f"test-{secrets.token_hex(8)}", ctx.db.workspace_id, info["subscription_id"], "cancelled"))
    else:
        await ctx.db.update_workspace({"$set": {"billing.cancel_at_period_end": True}})
    await record(ctx.db, ctx.user, "billing.cancelled", "Cancelled the paid plan")
    return {"ok": True}


@router.post("/billing/webhook/{provider}", tags=["billing"])
async def provider_webhook(provider: str, request: Request):
    p = billing.get_provider()
    if p.name != provider:
        raise NotFound()
    try:
        event = p.parse_webhook(await request.body(), request.headers)
    except (billing.BadSignature, KeyError, ValueError):
        raise ApiError("The signature is not valid.", code="bad_signature") from None
    if event:
        await billing.apply_event(event)
    return {"ok": True}


# ── Privacy ────────────────────────────────────────────────────────────────
@router.get("/privacy/visitors", tags=["privacy"])
async def visitors(ctx: Ctx = Depends(member("admin")), page: Page = Depends(paging), q: str = Query("", max_length=100)):
    query = text_search(q, ["email", "name"]) if q.strip() else {}
    rows = await ctx.db.visitors.find(query).sort("last_seen_at", -1).skip(page.skip).limit(page.page_size).to_list()
    items = []
    for v in rows:
        ids = [str(c["_id"]) async for c in ctx.db.conversations.find({"visitor_id": v["visitor_id"]}, {"_id": 1})]
        items.append({"visitor_id": v["visitor_id"], "name": v.get("name"), "email": v.get("email"), "conversations": len(ids), "last_seen_at": v.get("last_seen_at"),
                      "leads": await ctx.db.leads.count({"$or": [{"visitor_id": v["visitor_id"]}, {"conversation_id": {"$in": ids}}]}),
                      "tickets": await ctx.db.tickets.count({"conversation_id": {"$in": ids}})})
    return page.wrap(items, await ctx.db.visitors.count(query))


@router.get("/privacy/visitors/{visitor_id}/export", tags=["privacy"])
async def export(visitor_id: str, ctx: Ctx = Depends(member("admin"))):
    data = await export_visitor(ctx.db, visitor_id)
    await record(ctx.db, ctx.user, "privacy.exported", "Exported one visitor's data")
    return Response(json.dumps(data, default=lambda o: o.isoformat(), ensure_ascii=False, indent=2), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="visitor-data.json"'})


@router.delete("/privacy/visitors/{visitor_id}", tags=["privacy"])
async def erase(visitor_id: str, ctx: Ctx = Depends(member("admin"))):
    deleted = await delete_visitor(ctx.db, visitor_id)
    if not any(deleted.values()) and not await ctx.db.visitors.count({"visitor_id": visitor_id}):
        pass  # nothing left is also a success
    await record(ctx.db, ctx.user, "privacy.deleted", "Deleted one visitor's data")
    return {"ok": True, "deleted": deleted}


# ── Operator panel ─────────────────────────────────────────────────────────
class AdminEdit(Body):
    plan: str = Field(max_length=40)


@router.get("/admin/workspaces", tags=["operator"])
async def admin_workspaces(_: dict = Depends(superadmin), page: Page = Depends(paging), q: str = Query("", max_length=100)):
    rows, total = await system.all_workspaces(page.page, page.page_size, q)
    items = []
    for w in rows:
        db = TenantDB(str(w["_id"]))
        owner, used, bot = await db.members.find_one({"role": "owner"}, {"email": 1, "name": 1}), await usage.current(db), await db.chatbots.find_one({}, {"last_seen_at": 1})
        items.append({"id": str(w["_id"]), "name": w["name"], "website": w.get("website"), "plan": plan_of(w).id, "is_demo": bool(w.get("is_demo")), "created_at": w["created_at"],
                      "owner": {"name": owner["name"], "email": owner["email"]} if owner else None, "ai_replies": used.get("ai_replies", 0),
                      "estimated_cost_usd": round(used.get("cost_usd", 0), 4), "conversations": await db.conversations.count({"channel": {"$ne": "test"}}),
                      "last_seen_at": (bot or {}).get("last_seen_at")})
    return page.wrap(items, total, plans=[{"id": p.id, "name": p.name} for p in PLANS.values()])


@router.patch("/admin/workspaces/{workspace_id}", tags=["operator"])
async def admin_edit(workspace_id: str, body: AdminEdit, user: dict = Depends(superadmin)):
    if body.plan not in PLANS:
        raise ApiError("This plan does not exist.", code="invalid_input", status=422, fields={"plan": "Not available."})
    from app.db.tenant import parse_id
    db = TenantDB(str(parse_id(workspace_id, "This workspace")))
    await db.update_workspace({"$set": {"plan": body.plan}})
    await record(db, {"name": "Operator", "_id": user["_id"]}, "billing.plan_set", f"Plan set to {PLANS[body.plan].name}")
    return {"ok": True}
