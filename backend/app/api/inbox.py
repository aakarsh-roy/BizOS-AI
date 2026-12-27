from datetime import date, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from pydantic import Field

from app.api.auth import Body
from app.api.deps import Ctx, Page, member, paging
from app.core.ratelimit import limit
from app.db.tenant import now, parse_id, text_search
from app.services.audit import record
from app.services.bot import get_bot
from app.services.chat import add_message, message_view, messages_after, open_conversation, reply_stream
from app.services.events import emit
from app.services.privacy import delete_conversations
from app.services.records import check_assignee, lead_view, people, person, ticket_view

router = APIRouter(tags=["conversations"])
SSE_HEADERS = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"}


class Reply(Body):
    text: str = Field(min_length=1, max_length=4000)


class Assign(Body):
    assignee_id: str | None


class TestMessage(Body):
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = None


def conv_view(c: dict, names: dict[str, str]) -> dict:
    return {"id": str(c["_id"]), "title": c.get("title") or "Conversation", "channel": c.get("channel", "widget"), "status": c.get("status", "bot"),
            "visitor": {"id": c.get("visitor_id"), "name": c.get("visitor_name"), "email": c.get("visitor_email")}, "assignee": person(c.get("assignee_id"), names),
            "last_message": c.get("last_message", ""), "message_count": c.get("message_count", 0), "unread": bool(c.get("unread")), "page_url": c.get("page_url"),
            "created_at": c["created_at"], "updated_at": c["updated_at"]}


def day_range(start: date | None, end: date | None, tz: str) -> dict:
    zone = ZoneInfo(tz)
    out = {}
    if start:
        out["$gte"] = datetime.combine(start, time.min, zone)
    if end:
        out["$lt"] = datetime.combine(end + timedelta(days=1), time.min, zone)
    return out


def assignee_filter(value: str | None, ctx: Ctx, key: str) -> dict:
    if not value:
        return {}
    return {key: {"me": ctx.user_id, "none": None}.get(value, value)}


@router.get("/conversations")
async def list_conversations(ctx: Ctx = Depends(member()), page: Page = Depends(paging), status: Literal["bot", "waiting", "human", "closed"] | None = None,
                             channel: Literal["widget", "test", "api"] | None = None, q: str = Query("", max_length=100), assignee: str | None = None,
                             start: date | None = Query(None, alias="from"), end: date | None = Query(None, alias="to")):
    base: dict = {"channel": channel or {"$ne": "test"}} | assignee_filter(assignee, ctx, "assignee_id")
    span = day_range(start, end, (await ctx.db.workspace()).get("timezone") or "UTC")
    if span:
        base["created_at"] = span
    if q.strip():
        search = text_search(q, ["title", "last_message", "visitor_name", "visitor_email"])
        rows = await ctx.db.messages.find(text_search(q, ["text"]), {"conversation_id": 1}).sort("created_at", -1).limit(500).to_list()
        search["$or"].append({"_id": {"$in": [parse_id(i) for i in {r["conversation_id"] for r in rows}]}})
        base |= search
    counts = {"bot": 0, "waiting": 0, "human": 0, "closed": 0}
    for row in await ctx.db.conversations.aggregate([{"$match": base}, {"$group": {"_id": "$status", "n": {"$sum": 1}}}]):
        if row["_id"] in counts:
            counts[row["_id"]] = row["n"]
    rows = []
    if status:
        rows = await ctx.db.conversations.find(base | {"status": status}).sort("updated_at", -1).skip(page.skip).limit(page.page_size).to_list()
    else:
        # People who wait come first, whatever the date. The rest follows, newest first.
        if page.skip < counts["waiting"]:
            rows = await ctx.db.conversations.find(base | {"status": "waiting"}).sort("updated_at", -1).skip(page.skip).limit(page.page_size).to_list()
        room = page.page_size - len(rows)
        if room:
            rest = ctx.db.conversations.find(base | {"status": {"$ne": "waiting"}}).sort("updated_at", -1)
            rows += await rest.skip(max(0, page.skip - counts["waiting"])).limit(room).to_list()
    names = await people(ctx.db)
    return page.wrap([conv_view(c, names) for c in rows], counts[status] if status else sum(counts.values()), counts=counts)


@router.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: str, ctx: Ctx = Depends(member())):
    conv = await ctx.db.conversations.get(conversation_id, "This conversation")
    if conv.get("unread"):
        await ctx.db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"unread": False}})
    names = await people(ctx.db)
    link = {"conversation_id": conversation_id}
    rows = (await ctx.db.messages.find(link).sort("created_at", -1).limit(1000).to_list())[::-1]
    return {"conversation": conv_view(conv, names), "messages": [message_view(m) for m in rows],
            "tickets": [ticket_view(t, names) async for t in ctx.db.tickets.find(link)], "leads": [lead_view(x, names) async for x in ctx.db.leads.find(link)]}


@router.get("/conversations/{conversation_id}/messages")
async def new_messages(conversation_id: str, ctx: Ctx = Depends(member()), after: str | None = None):
    conv = await ctx.db.conversations.get(conversation_id, "This conversation")
    rows = await messages_after(ctx.db, conversation_id, after)
    if conv.get("unread"):
        await ctx.db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"unread": False}})
    return {"messages": [message_view(m) for m in rows], "status": conv["status"]}


async def _change(ctx: Ctx, conversation_id: str, changes: dict, note: str | None) -> dict:
    conv = await ctx.db.conversations.update_by_id(conversation_id, {"$set": changes | {"updated_at": now()}}, "This conversation")
    if note:
        await add_message(ctx.db, conv, "system", note)
    return {"conversation": conv_view(await ctx.db.conversations.get(conversation_id), await people(ctx.db))}


@router.post("/conversations/{conversation_id}/takeover")
async def takeover(conversation_id: str, ctx: Ctx = Depends(member())):
    conv = await ctx.db.conversations.get(conversation_id, "This conversation")
    mine = conv["status"] == "human" and conv.get("assignee_id") == ctx.user_id
    return await _change(ctx, conversation_id, {"status": "human", "assignee_id": ctx.user_id, "unread": False, "handoff": True}, None if mine else f"{ctx.user['name']} joined the chat")


@router.post("/conversations/{conversation_id}/handback")
async def handback(conversation_id: str, ctx: Ctx = Depends(member())):
    return await _change(ctx, conversation_id, {"status": "bot", "assignee_id": None}, "The assistant is back in the chat")


@router.post("/conversations/{conversation_id}/close")
async def close(conversation_id: str, ctx: Ctx = Depends(member())):
    out = await _change(ctx, conversation_id, {"status": "closed", "closed_at": now(), "unread": False}, "This chat was closed")
    await emit(ctx.db, "conversation.closed", {"conversation_id": conversation_id, "visitor": out["conversation"]["visitor"]})
    return out


@router.post("/conversations/{conversation_id}/reopen")
async def reopen(conversation_id: str, ctx: Ctx = Depends(member())):
    return await _change(ctx, conversation_id, {"status": "human", "assignee_id": ctx.user_id, "closed_at": None}, f"{ctx.user['name']} reopened the chat")


@router.post("/conversations/{conversation_id}/reply", status_code=201)
async def reply(conversation_id: str, body: Reply, ctx: Ctx = Depends(member())):
    conv = await ctx.db.conversations.get(conversation_id, "This conversation")
    if conv["status"] != "human" or conv.get("assignee_id") != ctx.user_id:
        await takeover(conversation_id, ctx)
    return {"message": message_view(await add_message(ctx.db, conv, "agent", body.text, author=ctx.user["name"], agent_id=ctx.user_id))}


@router.patch("/conversations/{conversation_id}")
async def assign(conversation_id: str, body: Assign, ctx: Ctx = Depends(member())):
    await check_assignee(ctx.db, body.assignee_id)
    return await _change(ctx, conversation_id, {"assignee_id": body.assignee_id}, None)


@router.delete("/conversations/{conversation_id}")
async def delete(conversation_id: str, ctx: Ctx = Depends(member("admin"))):
    conv = await ctx.db.conversations.get(conversation_id, "This conversation")
    await delete_conversations(ctx.db, [conv])
    await record(ctx.db, ctx.user, "conversation.deleted", "Deleted a conversation")
    return {"ok": True}


@router.post("/chat/test")
async def test_chat(body: TestMessage, ctx: Ctx = Depends(member())):
    """Try the bot from the dashboard. Nothing here counts as a visitor, lead or ticket."""
    await limit("test-chat", ctx.user_id, 30)
    conv = await open_conversation(ctx.db, body.conversation_id, visitor_id=f"user-{ctx.user_id}", channel="test", first_message=body.message)
    if conv["status"] != "bot":
        await ctx.db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"status": "bot"}})
        conv["status"] = "bot"
    return StreamingResponse(reply_stream(ctx.db, await get_bot(ctx.db), conv, body.message), media_type="text/event-stream", headers=SSE_HEADERS)
