"""Conversations: who may continue them, what is stored, and how an answer is streamed."""

import asyncio
import json
from collections.abc import AsyncGenerator, AsyncIterator
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pymongo.errors import DuplicateKeyError

from app.ai.engine import Turn, TurnResult, run_turn
from app.ai.provider import ModelError
from app.ai.tools import ToolContext, allowed_tools
from app.core.config import get_settings
from app.core.errors import NotFound, TooManyRequests
from app.core.logging import get_logger
from app.db import system
from app.db.tenant import TenantDB, now, parse_id
from app.services import usage
from app.services.events import emit

log = get_logger("services.chat")
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
_running = 0


def message_view(m: dict) -> dict:
    return {"id": str(m["_id"]), "role": m["role"], "text": m.get("text", ""), "author": m.get("author"), "sources": m.get("sources") if not m.get("legacy") else [],
            "actions": m.get("actions") if not m.get("legacy") else [], "feedback": m.get("feedback"), "answered": m.get("answered"), "created_at": m["created_at"]}


def is_open(days: dict, t: datetime) -> bool:
    """Whether the shop is open at local time `t`. A day whose closing time is earlier than its opening time runs past midnight."""
    clock = t.strftime("%H:%M")
    today, yesterday = days.get(DAYS[t.weekday()]), days.get(DAYS[t.weekday() - 1])
    if today and today["open"] <= clock and (clock < today["close"] or today["close"] < today["open"]):
        return True
    return bool(yesterday and yesterday["close"] < yesterday["open"] and clock < yesterday["close"])


def away_message(bot: dict, timezone: str) -> str | None:
    hours = bot.get("hours") or {}
    if not hours.get("enabled"):
        return None
    try:
        t = datetime.now(ZoneInfo(timezone))
    except (ZoneInfoNotFoundError, ValueError):
        t = datetime.now(ZoneInfo("UTC"))
    if is_open(hours.get("days") or {}, t):
        return None
    return hours.get("away_message") or "We are closed right now and will reply when we open."


async def open_conversation(db: TenantDB, conversation_id: str | None, *, visitor_id: str, channel: str, first_message: str, page_url: str | None = None,
                            visitor: dict | None = None) -> dict:
    """Continue the visitor's own conversation or start a new one. Another visitor's ID is treated as unknown."""
    if conversation_id:
        conv = await db.conversations.find_one({"_id": parse_id(conversation_id, "This conversation"), "visitor_id": visitor_id, "channel": channel})
        if not conv:
            raise NotFound("This conversation")
        return conv
    t = now()
    title = " ".join(first_message.split())
    doc = {"title": title[:70] + ("…" if len(title) > 70 else ""), "channel": channel, "status": "bot", "visitor_id": visitor_id,
           "visitor_name": (visitor or {}).get("name"), "visitor_email": (visitor or {}).get("email"), "assignee_id": None, "last_message": "",
           "message_count": 0, "bot_replies": 0, "unread": False, "page_url": page_url, "handoff": False, "has_ticket": False, "has_lead": False,
           "created_at": t, "updated_at": t}
    doc["_id"] = await db.conversations.insert(doc)
    return doc


async def add_message(db: TenantDB, conv: dict, role: str, text: str, *, unread: bool = False, client_id: str | None = None, **extra) -> dict:
    doc = {"conversation_id": str(conv["_id"]), "channel": conv["channel"], "role": role, "text": text, "created_at": now(), **extra}
    if client_id:
        doc["client_id"] = client_id
    doc["_id"] = await db.messages.insert(doc)
    changes = {"last_message": " ".join(text.split())[:200], "updated_at": doc["created_at"]}
    if unread:
        changes["unread"] = True
    inc = {"message_count": 1} | ({"bot_replies": 1} if role == "bot" else {})
    if not await db.conversations.update_one({"_id": conv["_id"]}, {"$set": changes, "$inc": inc}):
        await db.messages.delete_one({"_id": doc["_id"]})  # the conversation was deleted while this was being written
    return doc


async def messages_after(db: TenantDB, conversation_id: str, after: str | None) -> list[dict]:
    """New messages since `after`. Messages from the same millisecond may repeat, so clients drop IDs they already have."""
    query: dict = {"conversation_id": conversation_id}
    if after:
        last = await db.messages.find_one({"conversation_id": conversation_id, "_id": parse_id(after)}, {"created_at": 1})
        if last:
            query |= {"created_at": {"$gte": last["created_at"]}, "_id": {"$ne": last["_id"]}}
    return await db.messages.find(query).sort([("created_at", 1), ("_id", 1)]).limit(200).to_list()


async def request_handoff(db: TenantDB, conv: dict, last_message: str) -> bool:
    updated = await db.conversations.find_one_and_update({"_id": conv["_id"], "status": {"$in": ["bot", "closed"]}},
                                                         {"$set": {"status": "waiting", "handoff": True, "unread": True, "handoff_at": now()}})
    if updated and conv["channel"] != "test":
        await emit(db, "handoff.requested", {"conversation_id": str(conv["_id"]), "last_message": last_message,
                                             "visitor": {"name": updated.get("visitor_name"), "email": updated.get("visitor_email")}})
    return bool(updated)


def sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


async def _with_keepalive(events: AsyncGenerator[dict]) -> AsyncIterator[dict | None]:
    """Yield None every few seconds while the model is thinking, so proxies keep the connection open."""
    it = events.__aiter__()
    task: asyncio.Task | None = None
    try:
        while True:
            task = asyncio.ensure_future(it.__anext__())
            while not (await asyncio.wait({task}, timeout=10))[0]:
                yield None
            try:
                event = task.result()
            except StopAsyncIteration:
                return
            yield event
    finally:
        if task and not task.done():
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        await events.aclose()


async def reply_stream(db: TenantDB, bot: dict, conv: dict, message: str, *, client_id: str | None = None) -> AsyncIterator[str]:
    """Store the visitor's message, answer it, store the answer. Yields SSE text."""
    global _running
    test = conv["channel"] == "test"
    conv_id = str(conv["_id"])
    if conv["status"] == "closed":
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"status": "bot", "closed_at": None}})
        conv["status"] = "bot"
    with_person = conv["status"] in ("waiting", "human")

    try:
        visitor_msg = await add_message(db, conv, "visitor", message, client_id=client_id, unread=with_person)
    except DuplicateKeyError:
        # A retry of a message we already have. If the answer was finished meanwhile, send that.
        visitor_msg = await db.messages.find_one({"conversation_id": conv_id, "client_id": client_id}) or {}
        done = await db.messages.find_one({"conversation_id": conv_id, "role": "bot", "reply_to": str(visitor_msg["_id"]), "stopped": {"$ne": True}})
        if done:
            yield sse({"type": "start", "conversation_id": conv_id, "visitor_message_id": str(visitor_msg["_id"])})
            yield sse({"type": "delta", "text": done["text"]})
            if done.get("sources"):
                yield sse({"type": "sources", "items": done["sources"]})
            yield sse({"type": "done", "message_id": str(done["_id"]), "status": conv["status"], "answered": done.get("answered")})
            return
        message = visitor_msg["text"]

    yield sse({"type": "start", "conversation_id": conv_id, "visitor_message_id": str(visitor_msg["_id"])})
    if with_person:
        yield sse({"type": "done", "message_id": None, "status": conv["status"], "answered": None})
        return
    if not await usage.reserve_reply(db):
        yield sse({"type": "form", "form": "contact", "reason": "limit"})
        yield sse({"type": "done", "message_id": None, "status": conv["status"], "answered": None})
        return
    if _running >= get_settings().MAX_CONCURRENT_CHATS:
        await usage.release_reply(db)
        yield sse({"type": "error", "code": "busy", "message": "We are very busy right now. Please try again in a moment.", "retryable": True})
        return

    _running += 1
    result: TurnResult | None = None
    streamed = ""
    try:
        workspace = await db.workspace()
        rows = await db.messages.find({"conversation_id": conv_id, "_id": {"$ne": visitor_msg["_id"]}, "role": {"$in": ["visitor", "bot", "agent"]}},
                                      {"role": 1, "text": 1}).sort("created_at", -1).limit(12).to_list()
        history = [{"role": r["role"], "text": r["text"]} for r in reversed(rows) if r.get("text")]
        tools = allowed_tools(bot["actions"])
        ctx = ToolContext(db=db, conversation_id=conv_id, visitor_id=conv["visitor_id"], channel=conv["channel"], allowed=tools, test=test, message=message,
                          visitor_text="\n".join([*(h["text"] for h in history if h["role"] == "visitor"), message]))
        turn = Turn(ctx=ctx, bot=bot, business=workspace["name"], timezone=workspace.get("timezone") or "UTC", history=history, message=message,
                    away=away_message(bot, workspace.get("timezone") or "UTC"))
        async for event in _with_keepalive(run_turn(turn)):
            if event is None:
                yield ": keep-alive\n\n"
            elif event["type"] == "result":
                result = event["result"]
            else:
                if event["type"] == "delta":
                    streamed += event["text"]
                yield sse(event)
        if result is None:
            raise ModelError("no result")
        saved = await _save(db, conv, visitor_msg, result)
        status = "bot"
        if result.handoff:
            await request_handoff(db, conv, message)
            status = "waiting"
            if turn.away:
                yield sse({"type": "form", "form": "contact", "reason": "away"})
        yield sse({"type": "done", "message_id": str(saved["_id"]), "status": status, "answered": result.answered})
    except ModelError:
        await usage.release_reply(db)
        log.error("no model could answer", extra={"conversation_id": conv_id})
        yield sse({"type": "error", "code": "answer_failed", "message": "I could not answer just now. Please try again.", "retryable": True})
    except (asyncio.CancelledError, GeneratorExit):
        # The visitor pressed Stop or lost the connection: keep what they saw.
        if streamed.strip() and result is None:
            asyncio.get_running_loop().create_task(_save_partial(db, conv, visitor_msg, streamed))
        raise
    except Exception:
        await usage.release_reply(db)
        log.exception("chat failed", extra={"conversation_id": conv_id})
        yield sse({"type": "error", "code": "server_error", "message": "Something went wrong. Please try again.", "retryable": True})
    finally:
        _running -= 1


async def _save(db: TenantDB, conv: dict, visitor_msg: dict, result: TurnResult) -> dict:
    saved = await add_message(db, conv, "bot", result.text, sources=result.sources, actions=result.actions, answered=result.answered,
                              reply_to=str(visitor_msg["_id"]), model=result.model, input_tokens=result.input_tokens, output_tokens=result.output_tokens,
                              query=result.query)
    if result.answered is not None:
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"last_answered": result.answered}})
    await usage.record_tokens(db, result.input_tokens, result.output_tokens)
    if result.answered is False and conv["channel"] != "test":
        await system.enqueue_job("knowledge_gap", db.workspace_id, {
            "question": visitor_msg["text"][:500], "query": result.query[:300], "conversation_id": str(conv["_id"])})
    return saved


async def _save_partial(db: TenantDB, conv: dict, visitor_msg: dict, text: str) -> None:
    await add_message(db, conv, "bot", text.strip(), sources=[], actions=[], answered=None, reply_to=str(visitor_msg["_id"]), stopped=True)


def check_capacity() -> None:
    if _running >= get_settings().MAX_CONCURRENT_CHATS:
        raise TooManyRequests(5, "We are very busy right now. Please try again in a moment.")
