"""Public API for the chat widget on customers' websites. No cookies: a short-lived signed token is the credential."""

import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import EmailStr, Field

from app.api.auth import Body
from app.api.inbox import SSE_HEADERS
from app.core.config import get_settings
from app.core.errors import Forbidden, NotFound
from app.core.ratelimit import client_ip, limit
from app.core.security import SessionExpired, issue_token, read_token
from app.db import system
from app.db.tenant import TenantDB, now, parse_id
from app.services.bot import get_bot, widget_config
from app.services.chat import add_message, away_message, message_view, messages_after, open_conversation, reply_stream, request_handoff
from app.services.privacy import delete_visitor
from app.services.records import create_ticket, save_lead

router = APIRouter(prefix="/widget", tags=["widget"])
SLOW_DOWN = "You are sending messages very quickly. Please wait a moment."


class NewSession(Body):
    bot_id: str = Field(min_length=8, max_length=64)
    resume_token: str | None = Field(None, max_length=1000)
    page_url: str | None = Field(None, max_length=1000)


class Chat(Body):
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = None
    client_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class Feedback(Body):
    message_id: str
    rating: Literal["up", "down"]


class Handoff(Body):
    conversation_id: str | None = None  # empty when the visitor asks for a person before writing anything


class Contact(Body):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    phone: str | None = Field(None, max_length=25)
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = None


@dataclass
class Visitor:
    db: TenantDB
    id: str
    page: str | None
    ip: str


def _origin_of(request: Request) -> str | None:
    origin = request.headers.get("origin") or request.headers.get("referer")
    if not origin or origin == "null":
        return None
    try:
        parts = urlsplit(origin)
        parts.port  # noqa: B018  raises ValueError when it is not a valid port
    except ValueError:
        return None
    return f"{parts.scheme}://{parts.netloc.lower()}" if parts.hostname else None


def _check_origin(bot: dict, request: Request) -> None:
    """One layer only: a program outside a browser can send any Origin. Limits and signed sessions do the rest."""
    allowed = bot.get("allowed_origins") or []
    if not allowed:
        return
    origin = _origin_of(request)
    host = lambda o: (urlsplit(o).hostname or "").removeprefix("www.")  # noqa: E731
    if origin and (origin == get_settings().app_url or any(host(o) == host(origin) and (urlsplit(o).port == urlsplit(origin).port) for o in allowed)):
        return
    raise Forbidden("This chat is not available on this website.", code="origin_not_allowed")


async def visitor(request: Request) -> Visitor:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise SessionExpired("Start a new chat session.")
    claims = read_token("widget", token)
    ip = client_ip(request)
    return Visitor(TenantDB(claims["ws"]), claims["vid"], claims.get("page"), ip)


async def _bot(v: Visitor, request: Request) -> dict:
    bot = await get_bot(v.db)
    _check_origin(bot, request)
    return bot


@router.post("/session")
async def session(body: NewSession, request: Request):
    s, ip = get_settings(), client_ip(request)
    await limit("widget-session", ip, s.WIDGET_SESSIONS_IP_PER_MINUTE)
    workspace_id = await system.workspace_id_for_bot(body.bot_id)
    if not workspace_id:
        raise NotFound("This chatbot")
    db = TenantDB(workspace_id)
    bot, workspace = await get_bot(db), await db.workspace()
    _check_origin(bot, request)

    visitor_id = None
    if body.resume_token:
        try:
            claims = read_token("widget-resume", body.resume_token)
            if claims["ws"] == workspace_id:
                visitor_id = claims["vid"]
        except SessionExpired:
            pass
    returning = visitor_id is not None
    visitor_id = visitor_id or f"v_{secrets.token_urlsafe(16)}"

    page = body.page_url if body.page_url and body.page_url.startswith(("http://", "https://")) else None
    page = page.split("?")[0].split("#")[0] if page else None  # query strings may hold private data
    origin = _origin_of(request)
    if origin and origin != s.app_url and (not bot.get("last_seen_at") or now() - bot["last_seen_at"] > timedelta(minutes=5)):
        await db.chatbots.update_one({}, {"$set": {"last_seen_at": now(), "last_seen_url": page or origin}})

    conversation = None
    if returning:
        conv = await db.conversations.find_one({"visitor_id": visitor_id, "channel": "widget", "hidden_from_visitor": {"$ne": True}}, sort=[("updated_at", -1)])
        if conv:
            rows = await db.messages.find({"conversation_id": str(conv["_id"])}).sort("created_at", -1).limit(100).to_list()
            conversation = {"id": str(conv["_id"]), "status": conv["status"], "messages": [message_view(m) for m in reversed(rows)]}
    claims = {"ws": workspace_id, "vid": visitor_id}
    ttl = timedelta(minutes=s.WIDGET_TOKEN_MINUTES)
    return {"token": issue_token("widget", claims | {"page": (page or "")[:300]}, ttl), "expires_in": int(ttl.total_seconds()),
            "resume_token": issue_token("widget-resume", claims, timedelta(days=90)),
            "config": widget_config(bot, workspace, away_message(bot, workspace.get("timezone") or "UTC")), "conversation": conversation}


async def _touch(v: Visitor) -> None:
    await v.db.visitors.update_one({"visitor_id": v.id}, {"$set": {"last_seen_at": now()}, "$setOnInsert": {"created_at": now()}}, upsert=True)


async def _own(v: Visitor, conversation_id: str) -> dict:
    conv = await v.db.conversations.find_one({"_id": parse_id(conversation_id, "This conversation"), "visitor_id": v.id, "channel": "widget"})
    if not conv:
        raise NotFound("This conversation")
    return conv


@router.post("/chat")
async def chat(body: Chat, request: Request, v: Visitor = Depends(visitor)):
    s = get_settings()
    await limit("chat-ip", v.ip, s.WIDGET_IP_PER_MINUTE, message=SLOW_DOWN)
    await limit("chat-visitor", v.id, s.WIDGET_VISITOR_PER_MINUTE, message=SLOW_DOWN)
    await limit("chat-workspace", v.db.workspace_id, s.WIDGET_WORKSPACE_PER_MINUTE, message="This chat is very busy right now. Please try again in a minute.")
    bot = await _bot(v, request)
    known = await v.db.visitors.find_one({"visitor_id": v.id})
    conv = await open_conversation(v.db, body.conversation_id, visitor_id=v.id, channel="widget", first_message=body.message, page_url=v.page or None, visitor=known)
    await _touch(v)
    return StreamingResponse(reply_stream(v.db, bot, conv, body.message, client_id=body.client_id), media_type="text/event-stream", headers=SSE_HEADERS)


@router.get("/messages")
async def messages(conversation_id: str, after: str | None = None, v: Visitor = Depends(visitor)):
    await limit("widget-poll", v.id, 90)
    conv = await _own(v, conversation_id)
    return {"messages": [message_view(m) for m in await messages_after(v.db, conversation_id, after)], "status": conv["status"]}


@router.post("/feedback")
async def feedback(body: Feedback, v: Visitor = Depends(visitor)):
    await limit("widget-action", v.id, 30)
    msg = await v.db.messages.get(body.message_id, "This message")
    await _own(v, msg["conversation_id"])
    if msg["role"] != "bot":
        raise NotFound("This message")
    await v.db.messages.update_one({"_id": msg["_id"]}, {"$set": {"feedback": body.rating}})
    return {"ok": True}


@router.post("/handoff")
async def handoff(body: Handoff, request: Request, v: Visitor = Depends(visitor)):
    await limit("widget-action", v.id, 30)
    await limit("widget-handoff-ip", v.ip, 20, 600)  # each one emails the team, and a new visitor costs nothing
    bot = await _bot(v, request)
    if not bot["actions"].get("handoff"):
        raise Forbidden("Talking to a person is not available here.")
    if body.conversation_id:
        conv = await _own(v, body.conversation_id)
    else:
        conv = await open_conversation(v.db, None, visitor_id=v.id, channel="widget", first_message="Asked for a person", page_url=v.page or None)
        await _touch(v)
    conversation_id = str(conv["_id"])
    if await request_handoff(v.db, conv, conv.get("last_message", "")):
        await add_message(v.db, conv, "system", "You asked to talk to a person", unread=True)
    away = away_message(bot, (await v.db.workspace()).get("timezone") or "UTC")
    status = (await _own(v, conversation_id))["status"]
    return {"conversation_id": conversation_id, "status": status, "message": away or "We have told the team. A person will reply here."}


@router.post("/contact")
async def contact(body: Contact, request: Request, v: Visitor = Depends(visitor)):
    await limit("widget-contact", v.id, 5, 600)
    await limit("widget-contact-ip", v.ip, 20, 600)
    await _bot(v, request)
    conversation_id = str((await _own(v, body.conversation_id))["_id"]) if body.conversation_id else None
    await _touch(v)
    await v.db.visitors.update_one({"visitor_id": v.id}, {"$set": {"name": body.name, "email": body.email.lower()}})
    await save_lead(v.db, name=body.name, email=body.email, phone=body.phone, interest=body.message, source="form", conversation_id=conversation_id, visitor_id=v.id)
    ticket = await create_ticket(v.db, title=f"Message from {body.name}", description=body.message, priority="medium", source="form",
                                 requester={"name": body.name, "email": body.email.lower()}, conversation_id=conversation_id, visitor_id=v.id)
    return {"reference": f"T-{ticket['number']}"}


@router.post("/reset")
async def reset(v: Visitor = Depends(visitor)):
    """Start over: earlier chats stay with the business but are no longer shown on this device."""
    await limit("widget-action", v.id, 30)
    await v.db.conversations.update_many({"visitor_id": v.id}, {"$set": {"hidden_from_visitor": True}})
    return {"ok": True}


@router.delete("/me")
async def forget_me(v: Visitor = Depends(visitor)):
    await limit("widget-action", v.id, 30)
    return {"ok": True, "deleted": await delete_visitor(v.db, v.id, by_email=False)}
