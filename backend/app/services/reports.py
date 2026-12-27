"""Counted results for a time span: used by Analytics and by the weekly email."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.core.config import get_settings
from app.db import system
from app.db.tenant import TenantDB
from app.services.email import queue_email


def day_range(start: date | None, end: date | None, tz: str) -> dict:
    zone = ZoneInfo(tz)
    out = {}
    if start:
        out["$gte"] = datetime.combine(start, time.min, zone)
    if end:
        out["$lt"] = datetime.combine(end + timedelta(days=1), time.min, zone)
    return out


def _rate(part: int, whole: int) -> float | None:
    return round(part / whole, 4) if whole else None


async def summary(db: TenantDB, span: dict) -> dict:
    """Solved by the assistant = it replied, nobody had to step in, no ticket was opened and its last answer was not "I don't know"."""
    match = {"$match": {"created_at": span, "channel": {"$ne": "test"}}}
    yes = lambda cond: {"$sum": {"$cond": [cond, 1, 0]}}  # noqa: E731
    conv = (await db.conversations.aggregate([match, {"$group": {
        "_id": None, "n": {"$sum": 1}, "messages": {"$sum": "$message_count"}, "handoffs": yes({"$eq": ["$handoff", True]}),
        "engaged": yes({"$gt": ["$bot_replies", 0]}),
        "solved": yes({"$and": [{"$gt": ["$bot_replies", 0]}, {"$ne": ["$handoff", True]}, {"$ne": ["$has_ticket", True]}, {"$ne": ["$last_answered", False]}]})}}]) or [{}])[0]
    msg = (await db.messages.aggregate([{"$match": {"created_at": span, "channel": {"$ne": "test"}, "role": "bot"}}, {"$group": {
        "_id": None, "yes": yes({"$eq": ["$answered", True]}), "no": yes({"$eq": ["$answered", False]}),
        "up": yes({"$eq": ["$feedback", "up"]}), "down": yes({"$eq": ["$feedback", "down"]})}}]) or [{}])[0]
    n = conv.get("n", 0)
    return {"conversations": n, "messages": conv.get("messages", 0), "resolution_rate": _rate(conv.get("solved", 0), conv.get("engaged", 0)),
            "handoff_rate": _rate(conv.get("handoffs", 0), n), "answer_rate": _rate(msg.get("yes", 0), msg.get("yes", 0) + msg.get("no", 0)),
            "leads": await db.leads.count({"created_at": span}), "tickets": await db.tickets.count({"created_at": span}),
            "feedback_up": msg.get("up", 0), "feedback_down": msg.get("down", 0), "avg_messages": round(conv.get("messages", 0) / n, 1) if n else None}


def _percent(rate: float | None) -> str:
    return "none yet" if rate is None else f"{round(rate * 100)}%"


def _many(n: int, one: str, more: str) -> str:
    return f"{n:,} {one if n == 1 else more}"


async def schedule_weekly_emails() -> None:
    """Every workspace gets last week's results on Monday from 9 am in its own time zone, once."""
    for ws in await system.workspaces_for_weekly_email():
        try:
            local = datetime.now(ZoneInfo(ws.get("timezone") or "UTC"))
        except (ZoneInfoNotFoundError, ValueError):
            local = datetime.now(ZoneInfo("UTC"))
        if local.weekday() == 0 and local.hour >= 9:
            workspace_id, monday = str(ws["_id"]), local.date().isoformat()
            if await system.mark_weekly_email(workspace_id, monday):
                await system.enqueue_job("weekly_email", workspace_id, {"monday": monday})


async def send_weekly_email(db: TenantDB, monday: str) -> bool:
    workspace = await db.workspace()
    end = date.fromisoformat(monday) - timedelta(days=1)
    start, tz = end - timedelta(days=6), workspace.get("timezone") or "UTC"
    week = await summary(db, day_range(start, end, tz))
    if not week["conversations"]:
        return False  # an empty report helps nobody
    before = await summary(db, day_range(start - timedelta(days=7), start - timedelta(days=1), tz))
    gaps = await db.gaps.find({"status": "open", "last_asked_at": day_range(start, end, tz)}, {"topic": 1, "count": 1}).sort([("count", -1), ("last_asked_at", -1)]).limit(3).to_list()
    waiting = await db.conversations.count({"status": "waiting", "channel": {"$ne": "test"}})
    lines = [f"{start:%d %B} to {end:%d %B} on the website of {workspace['name']}:",
             f"{_many(week['conversations'], 'conversation', 'conversations')} ({before['conversations']:,} the week before)\n"
             f"Solved by the chatbot: {_percent(week['resolution_rate'])}\n"
             f"{_many(week['leads'], 'new lead', 'new leads')}, {_many(week['tickets'], 'new ticket', 'new tickets')}"]
    if waiting:
        lines.append(f"{_many(waiting, 'person is', 'people are')} still waiting for a reply from you.")
    app = get_settings().app_url
    if gaps:
        lines.append("Visitors asked this and your chatbot did not know:\n" + "\n".join(f"- {g['topic']}" for g in gaps))
        lines.append("Answer each one once, and it knows it from then on.")
        button = ("Add the answers", f"{app}/knowledge?tab=gaps")
    else:
        button = ("See the details", f"{app}/analytics")
    lines.append(f"You can turn this email off under Settings, Notifications: {app}/settings/notifications")
    prefs = workspace.get("notifications") or {}
    recipients = prefs.get("recipients") or [m["email"] async for m in db.members.find({"role": {"$in": ["owner", "admin"]}}, {"email": 1})]
    for to in recipients[:10]:
        await queue_email(to, f"Your week: {_many(week['conversations'], 'conversation', 'conversations')}", lines, button, db.workspace_id)
    return True
