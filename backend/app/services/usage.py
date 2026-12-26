"""Monthly counters per workspace: AI replies, tokens and estimated cost."""

from datetime import datetime

from app.ai.provider import cost_usd
from app.core.errors import LimitReached
from app.db.tenant import TenantDB, now
from app.services.plans import plan_of


def period(t: datetime | None = None) -> str:
    return (t or now()).strftime("%Y-%m")


def period_bounds() -> tuple[datetime, datetime]:
    start = now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start, start.replace(year=start.year + (start.month == 12), month=start.month % 12 + 1)


async def current(db: TenantDB) -> dict:
    return await db.usage.find_one({"period": period()}) or {}


async def reserve_reply(db: TenantDB) -> bool:
    """Count one AI reply before it is generated, so parallel chats cannot pass the limit."""
    limit = plan_of(await db.workspace()).ai_replies
    doc = await db.usage.find_one_and_update({"period": period()}, {"$inc": {"ai_replies": 1}}, upsert=True)
    if limit and doc and doc["ai_replies"] > limit:
        await db.usage.update_one({"period": period()}, {"$inc": {"ai_replies": -1}})
        return False
    return True


async def release_reply(db: TenantDB) -> None:
    await db.usage.update_one({"period": period()}, {"$inc": {"ai_replies": -1}})


async def record_tokens(db: TenantDB, input_tokens: int, output_tokens: int) -> None:
    if input_tokens or output_tokens:
        await db.usage.update_one({"period": period()}, {"$inc": {
            "input_tokens": input_tokens, "output_tokens": output_tokens, "cost_usd": cost_usd(input_tokens, output_tokens)}}, upsert=True)


async def check_room(db: TenantDB, what: str) -> None:
    plan = plan_of(await db.workspace())
    if what == "sources" and plan.sources and await db.sources.count({}) >= plan.sources:
        raise LimitReached(f"Your plan includes {plan.sources} knowledge items. Remove one or upgrade to add more.")
    if what == "resync" and not plan.resync:
        raise LimitReached("Automatic refresh is part of the Starter plan. You can still refresh by hand.")
    if what == "integrations" and not plan.integrations:
        raise LimitReached("Connecting other tools is part of the Growth plan.")
    if what == "members" and plan.members:
        used = await db.members.count({}) + await db.invites.count({"expires_at": {"$gt": now()}})
        if used >= plan.members:
            raise LimitReached(f"Your plan includes {plan.members} team member{'s' if plan.members > 1 else ''}. Upgrade to invite more.")
