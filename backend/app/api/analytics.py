from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query

from app.api.deps import Ctx, member
from app.api.inbox import day_range
from app.api.records import csv_response
from app.core.errors import ApiError
from app.knowledge.words import keywords
from app.services import usage
from app.services.plans import plan_of

router = APIRouter(prefix="/analytics", tags=["analytics"])
MAX_DAYS = 366


async def _range(ctx: Ctx, start: date | None, end: date | None) -> tuple[date, date, str]:
    tz = (await ctx.db.workspace()).get("timezone") or "UTC"
    end = end or datetime.now(ZoneInfo(tz)).date()
    start = start or end - timedelta(days=29)
    if start.year < 2020 or end.year > 2100 or start > end or (end - start).days >= MAX_DAYS:
        raise ApiError("Choose a start date before the end date, at most one year apart.", code="invalid_input", status=422, fields={"from": "Check the dates."})
    return start, end, tz


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


async def _summary(ctx: Ctx, span: dict) -> dict:
    """Solved by the assistant = it replied, nobody had to step in, no ticket was opened and its last answer was not "I don't know"."""
    match = {"$match": {"created_at": span, "channel": {"$ne": "test"}}}
    yes = lambda cond: {"$sum": {"$cond": [cond, 1, 0]}}  # noqa: E731
    conv = (await ctx.db.conversations.aggregate([match, {"$group": {
        "_id": None, "n": {"$sum": 1}, "messages": {"$sum": "$message_count"}, "handoffs": yes({"$eq": ["$handoff", True]}),
        "engaged": yes({"$gt": ["$bot_replies", 0]}),
        "solved": yes({"$and": [{"$gt": ["$bot_replies", 0]}, {"$ne": ["$handoff", True]}, {"$ne": ["$has_ticket", True]}, {"$ne": ["$last_answered", False]}]})}}]) or [{}])[0]
    msg = (await ctx.db.messages.aggregate([{"$match": {"created_at": span, "channel": {"$ne": "test"}, "role": "bot"}}, {"$group": {
        "_id": None, "yes": yes({"$eq": ["$answered", True]}), "no": yes({"$eq": ["$answered", False]}),
        "up": yes({"$eq": ["$feedback", "up"]}), "down": yes({"$eq": ["$feedback", "down"]})}}]) or [{}])[0]
    n = conv.get("n", 0)
    return {"conversations": n, "messages": conv.get("messages", 0), "resolution_rate": _rate(conv.get("solved", 0), conv.get("engaged", 0)),
            "handoff_rate": _rate(conv.get("handoffs", 0), n), "answer_rate": _rate(msg.get("yes", 0), msg.get("yes", 0) + msg.get("no", 0)),
            "leads": await ctx.db.leads.count({"created_at": span}), "tickets": await ctx.db.tickets.count({"created_at": span}),
            "feedback_up": msg.get("up", 0), "feedback_down": msg.get("down", 0), "avg_messages": round(conv.get("messages", 0) / n, 1) if n else None}


async def _daily(ctx: Ctx, start: date, end: date, span: dict, tz: str) -> list[dict]:
    days = {(start + timedelta(days=i)).isoformat(): {"conversations": 0, "leads": 0, "tickets": 0, "handoffs": 0} for i in range((end - start).days + 1)}
    key = {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at", "timezone": tz}}
    live = {"channel": {"$ne": "test"}}
    for name, col, extra in (("conversations", ctx.db.conversations, live), ("handoffs", ctx.db.conversations, live | {"handoff": True}),
                             ("leads", ctx.db.leads, {}), ("tickets", ctx.db.tickets, {})):
        for row in await col.aggregate([{"$match": {"created_at": span} | extra}, {"$group": {"_id": key, "n": {"$sum": 1}}}]):
            if row["_id"] in days:
                days[row["_id"]][name] = row["n"]
    return [{"date": d, **v} for d, v in days.items()]


async def _top_questions(ctx: Ctx, span: dict) -> list[dict]:
    """First questions of chats, grouped when they use the same words."""
    groups: dict[frozenset, dict] = {}
    rows = await ctx.db.messages.aggregate([
        {"$match": {"created_at": span, "channel": {"$ne": "test"}, "role": "bot", "answered": {"$in": [True, False]}, "reply_to": {"$type": "string"}}},
        {"$sort": {"created_at": -1}}, {"$limit": 3000}, {"$project": {"q": {"$toObjectId": "$reply_to"}}}])
    ids = [r["q"] for r in rows]
    async for m in ctx.db.messages.find({"_id": {"$in": ids}}, {"text": 1}):
        words = frozenset(keywords(m["text"]))
        if words:
            g = groups.setdefault(words, {"question": m["text"][:160], "count": 0})
            g["count"] += 1
    merged: list[tuple[frozenset, dict]] = []
    for words, g in sorted(groups.items(), key=lambda x: -x[1]["count"])[:400]:
        for other, target in merged:
            if len(words & other) / len(words | other) >= 0.6:
                target["count"] += g["count"]
                break
        else:
            merged.append((words, g))
    return sorted((g for _, g in merged), key=lambda g: -g["count"])[:10]


@router.get("")
async def analytics(ctx: Ctx = Depends(member()), start: date | None = Query(None, alias="from"), end: date | None = Query(None, alias="to")):
    start, end, tz = await _range(ctx, start, end)
    span, days = day_range(start, end, tz), (end - start).days + 1
    before = day_range(start - timedelta(days=days), start - timedelta(days=1), tz)
    busy = await ctx.db.conversations.aggregate([{"$match": {"created_at": span, "channel": {"$ne": "test"}}}, {"$group": {
        "_id": {"d": {"$isoDayOfWeek": {"date": "$created_at", "timezone": tz}}, "h": {"$hour": {"date": "$created_at", "timezone": tz}}}, "n": {"$sum": 1}}}])
    manager = ctx.role != "agent"  # cost is the business's matter
    used, workspace = await usage.current(ctx.db), await ctx.db.workspace()
    return {"range": {"from": start.isoformat(), "to": end.isoformat(), "timezone": tz}, "summary": await _summary(ctx, span), "previous": await _summary(ctx, before),
            "daily": await _daily(ctx, start, end, span, tz), "busy_hours": [{"weekday": r["_id"]["d"] - 1, "hour": r["_id"]["h"], "count": r["n"]} for r in busy],
            "top_questions": await _top_questions(ctx, span),
            "usage": {"ai_replies": used.get("ai_replies", 0), "limit": plan_of(workspace).ai_replies or None, "input_tokens": used.get("input_tokens", 0) if manager else None,
                      "output_tokens": used.get("output_tokens", 0) if manager else None, "estimated_cost_usd": round(used.get("cost_usd", 0), 4) if manager else None}}


@router.get("/export.csv")
async def export(ctx: Ctx = Depends(member()), start: date | None = Query(None, alias="from"), end: date | None = Query(None, alias="to")):
    start, end, tz = await _range(ctx, start, end)
    rows = await _daily(ctx, start, end, day_range(start, end, tz), tz)
    return csv_response("analytics.csv", ["Date", "Conversations", "Leads", "Tickets", "Handoffs"], [[r["date"], r["conversations"], r["leads"], r["tickets"], r["handoffs"]] for r in rows])
