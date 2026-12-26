"""Tell the team and connected systems when something happens."""

import hashlib
import hmac
import json
import time

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.safe_http import BlockedAddress, FetchError, fetch
from app.db import system
from app.db.tenant import TenantDB, now
from app.services.email import queue_email
from app.services.plans import plan_of

log = get_logger("services.events")
EVENT_TYPES = ["lead.created", "ticket.created", "ticket.updated", "handoff.requested", "conversation.closed"]
NOTICES_PER_HOUR = 100
_SWITCH = {"lead.created": "on_lead", "ticket.created": "on_ticket", "handoff.requested": "on_handoff"}


async def emit(db: TenantDB, event: str, data: dict) -> None:
    workspace = await db.workspace()
    if plan_of(workspace).integrations:  # paused, not deleted, after a move to a smaller plan
        async for hook in db.webhooks.find({"active": True, "events": event}):
            await queue_delivery(db, hook, event, data)
    prefs = workspace.get("notifications") or {}
    if event in _SWITCH and prefs.get(_SWITCH[event], True):
        await _notify(db, workspace, event, data, prefs)


async def _notify(db: TenantDB, workspace: dict, event: str, data: dict, prefs: dict) -> None:
    # Visitors can cause these, and an owner can enter any address. A cap keeps us from being used to flood mailboxes.
    if (await system.hit_counter(f"notify:{db.workspace_id}", 3600))[0] > NOTICES_PER_HOUR:
        log.warning("notification email skipped, too many this hour", extra={"workspace_id": db.workspace_id})
        return
    recipients = prefs.get("recipients") or [m["email"] async for m in db.members.find({"role": {"$in": ["owner", "admin"]}}, {"email": 1})]
    app = get_settings().app_url
    if event == "lead.created":
        subject = f"New lead: {data['name']}"
        lines = [f"{data['name']} left their details on your website.", f"Email: {data['email']}" + (f"\nPhone: {data['phone']}" if data.get("phone") else "")]
        if data.get("interest"):
            lines.append(f"Interested in: {data['interest']}")
        button = ("Open lead", f"{app}/leads?id={data['id']}")
    elif event == "ticket.created":
        subject = f"New ticket {data['reference']}: {data['title']}"
        lines = [data["description"][:800]]
        button = ("Open ticket", f"{app}/tickets?id={data['id']}")
    else:
        subject = "A visitor wants to talk to a person"
        lines = [f"A visitor on {workspace['name']}'s website is waiting for a reply.", f"Last message: {data.get('last_message', '')[:300]}"]
        button = ("Reply now", f"{app}/inbox?id={data['conversation_id']}")
    for to in recipients[:10]:
        await queue_email(to, subject, lines, button, db.workspace_id)


async def queue_delivery(db: TenantDB, hook: dict, event: str, data: dict) -> str:
    delivery_id = await db.deliveries.insert({"webhook_id": str(hook["_id"]), "event": event, "status": "queued", "attempts": 0, "response_status": None,
                                              "error": None, "created_at": now(), "payload": {"type": event, "created_at": now().isoformat(), "data": data}})
    await system.enqueue_job("webhook", db.workspace_id, {"delivery_id": str(delivery_id)})
    return str(delivery_id)


def sign(secret: str, body: bytes, timestamp: int) -> str:
    return hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()


class DeliveryFailed(Exception):
    pass


async def deliver(db: TenantDB, delivery_id: str) -> None:
    item = await db.deliveries.get(delivery_id)
    hook = await db.webhooks.find_one({"_id": _oid(item["webhook_id"])})
    if not hook or not hook["active"]:
        await db.deliveries.update_by_id(delivery_id, {"$set": {"status": "cancelled"}})
        return
    body = json.dumps({"id": delivery_id, **item["payload"]}, default=str, ensure_ascii=False).encode()
    ts = int(time.time())
    status, error = None, None
    try:
        r = await fetch(hook["url"], method="POST", content=body, max_redirects=0, timeout=10, max_bytes=100_000,
                        headers={"Content-Type": "application/json", "User-Agent": "webhooks/1.0", "X-Webhook-Event": item["event"],
                                 "X-Webhook-Id": delivery_id, "X-Webhook-Signature": f"t={ts},v1={sign(hook['secret'], body, ts)}"})
        status = r.status
        if not 200 <= status < 300:
            error = f"The address answered with {status}."
    except (FetchError, BlockedAddress) as exc:
        error = str(exc)
    await db.deliveries.update_by_id(delivery_id, {"$set": {"status": "failed" if error else "delivered", "response_status": status, "error": error,
                                                            "last_attempt_at": now()}, "$inc": {"attempts": 1}})
    await db.webhooks.update_one({"_id": hook["_id"]}, {"$set": {"last_status": "failed" if error else "delivered"}})
    if error:
        raise DeliveryFailed(error)


def _oid(value: str):
    from app.db.tenant import parse_id
    return parse_id(value)
