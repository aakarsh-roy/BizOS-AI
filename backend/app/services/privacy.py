"""Export and delete what is stored about one visitor, and apply retention."""

from datetime import timedelta

from app.core.errors import NotFound
from app.db.tenant import TenantDB, now
from app.services.chat import message_view
from app.services.gaps import forget_questions
from app.services.records import lead_view, ticket_view


async def _find(db: TenantDB, visitor_id: str, by_email: bool = True) -> tuple[dict | None, list[dict], list[dict], list[dict]]:
    visitor = await db.visitors.find_one({"visitor_id": visitor_id})
    convs = await db.conversations.find({"visitor_id": visitor_id}).to_list()
    ids = [str(c["_id"]) for c in convs]
    # A visitor can type any address, so their own delete request must not reach records matched only by email.
    email = (visitor or {}).get("email") if by_email else None
    match = {"$or": [{"visitor_id": visitor_id}, *([{"conversation_id": {"$in": ids}}] if by_email else []), *([{"email": email}] if email else [])]}
    leads = await db.leads.find(match).to_list()
    tickets = await db.tickets.find({"$or": [{"conversation_id": {"$in": ids}}, {"visitor_id": visitor_id}, *([{"requester.email": email}] if email else [])]}).to_list()
    return visitor, convs, leads, tickets


async def export_visitor(db: TenantDB, visitor_id: str) -> dict:
    visitor, convs, leads, tickets = await _find(db, visitor_id)
    if not visitor and not convs:
        raise NotFound("This visitor")
    out = []
    for c in convs:
        rows = await db.messages.find({"conversation_id": str(c["_id"])}).sort("created_at", 1).to_list()
        out.append({"started_at": c["created_at"], "page_url": c.get("page_url"), "messages": [
            {k: v for k, v in message_view(m).items() if k in ("role", "text", "created_at")} for m in rows]})
    return {"visitor": {"id": visitor_id, "name": (visitor or {}).get("name"), "email": (visitor or {}).get("email"),
                        "first_seen_at": (visitor or {}).get("created_at"), "last_seen_at": (visitor or {}).get("last_seen_at")},
            "conversations": out, "leads": [lead_view(x, {}) for x in leads], "tickets": [ticket_view(x, {}) for x in tickets], "exported_at": now()}


async def delete_visitor(db: TenantDB, visitor_id: str, by_email: bool = True) -> dict:
    visitor, convs, leads, tickets = await _find(db, visitor_id, by_email)
    said = await db.messages.find({"conversation_id": {"$in": [str(c["_id"]) for c in convs]}, "role": "visitor"}, {"text": 1}).to_list()
    await forget_questions(db, [m["text"] for m in said])
    await delete_conversations(db, convs)
    await db.leads.delete_many({"_id": {"$in": [x["_id"] for x in leads]}})
    await db.tickets.delete_many({"_id": {"$in": [x["_id"] for x in tickets]}})
    await db.visitors.delete_many({"visitor_id": visitor_id})
    return {"conversations": len(convs), "leads": len(leads), "tickets": len(tickets)}


async def delete_conversations(db: TenantDB, convs: list[dict]) -> None:
    ids = [str(c["_id"]) for c in convs]
    await db.messages.delete_many({"conversation_id": {"$in": ids}})
    await db.conversations.delete_many({"_id": {"$in": [c["_id"] for c in convs]}})


async def apply_retention(db: TenantDB, days: int) -> int:
    cutoff, removed = now() - timedelta(days=days), 0
    while True:
        convs = await db.conversations.find({"updated_at": {"$lt": cutoff}}, {"_id": 1}).limit(500).to_list()
        if not convs:
            break
        await delete_conversations(db, convs)
        removed += len(convs)
    async for v in db.visitors.find({"last_seen_at": {"$lt": cutoff}}, {"visitor_id": 1}):
        if not await db.conversations.find_one({"visitor_id": v["visitor_id"]}, {"_id": 1}):
            await db.visitors.delete_one({"_id": v["_id"]})
    return removed
