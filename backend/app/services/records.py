"""Tickets and leads: created the same way from the bot, the contact form, the dashboard and the API."""

from app.core.errors import ApiError
from app.db.tenant import TenantDB, now, parse_id
from app.services.events import emit


async def people(db: TenantDB) -> dict[str, str]:
    return {str(m["_id"]): m["name"] async for m in db.members.find({}, {"name": 1})}


def person(user_id: str | None, names: dict[str, str]) -> dict | None:
    return {"id": user_id, "name": names[user_id]} if user_id and user_id in names else None


def notes_view(doc: dict) -> list[dict]:
    notes = doc.get("notes") or []
    if isinstance(notes, str):  # written by an earlier version
        return [{"id": "imported", "text": notes, "author": "Imported", "created_at": doc["created_at"]}]
    return [{"id": n["id"], "text": n["text"], "author": n["author"], "created_at": n["created_at"]} for n in notes]


def ticket_view(d: dict, names: dict[str, str]) -> dict:
    r = d.get("requester") or {}
    return {"id": str(d["_id"]), "reference": f"T-{d.get('number', 0)}", "title": d["title"], "description": d["description"], "priority": d["priority"],
            "status": d["status"], "assignee": person(d.get("assigned_to"), names), "requester": {"name": r.get("name"), "email": r.get("email")},
            "conversation_id": d.get("conversation_id"), "notes": notes_view(d),
            "source": d.get("source") or ("chatbot" if d.get("created_by") == "chatbot" else "manual"),
            "created_at": d["created_at"], "updated_at": d["updated_at"]}


def lead_view(d: dict, names: dict[str, str]) -> dict:
    return {"id": str(d["_id"]), "name": d["name"], "email": d["email"], "phone": d.get("phone"), "interest": d.get("interest"),
            "status": d.get("status", "new"), "assignee": person(d.get("assigned_to"), names), "conversation_id": d.get("conversation_id"),
            "notes": notes_view(d), "source": d.get("source") if d.get("source") in ("chatbot", "manual", "form") else "manual",
            "created_at": d["created_at"], "updated_at": d.get("updated_at") or d["created_at"]}


async def create_ticket(db: TenantDB, *, title: str, description: str, priority: str, source: str, requester: dict | None = None,
                        conversation_id: str | None = None, created_by: str | None = None, assignee_id: str | None = None,
                        visitor_id: str | None = None) -> dict:
    t = now()
    doc: dict = {"number": await db.next_number("ticket"), "title": title, "description": description, "priority": priority, "status": "open",
           "source": source, "requester": requester or {}, "conversation_id": conversation_id, "visitor_id": visitor_id, "created_by": created_by or source,
           "assigned_to": assignee_id, "notes": [], "created_at": t, "updated_at": t}
    doc["_id"] = await db.tickets.insert(doc)
    if conversation_id:
        await db.conversations.update_one({"_id": parse_id(conversation_id)}, {"$set": {"has_ticket": True}})
        await remember_visitor(db, conversation_id, doc["requester"].get("name"), doc["requester"].get("email"))
    await emit(db, "ticket.created", _event(ticket_view(doc, {})))
    return doc


async def save_lead(db: TenantDB, *, name: str, email: str, phone: str | None, interest: str | None, source: str,
                    conversation_id: str | None = None, visitor_id: str | None = None) -> dict:
    """One lead per email address. A returning visitor updates the existing lead; earlier details are never overwritten by blanks."""
    t, email = now(), email.lower()
    existing = await db.leads.find_one({"email": email})
    if existing:
        changes: dict = {"updated_at": t}
        if phone and not existing.get("phone"):
            changes["phone"] = phone
        if interest and interest != existing.get("interest"):
            changes["interest"] = interest if not existing.get("interest") else f"{existing['interest']}\n{interest}"[-1500:]
        if conversation_id and not existing.get("conversation_id"):
            changes["conversation_id"] = conversation_id
        doc = await db.leads.update_by_id(str(existing["_id"]), {"$set": changes})
    else:
        doc = {"name": name, "email": email, "phone": phone, "interest": interest, "status": "new", "source": source,
               "conversation_id": conversation_id, "visitor_id": visitor_id, "assigned_to": None, "notes": [], "created_at": t, "updated_at": t}
        doc["_id"] = await db.leads.insert(doc)
    if conversation_id:
        await db.conversations.update_one({"_id": parse_id(conversation_id)}, {"$set": {"has_lead": True}})
        await remember_visitor(db, conversation_id, name, email)
    if not existing:
        await emit(db, "lead.created", _event(lead_view(doc, {})))
    return doc


def _event(view: dict) -> dict:
    return {k: v for k, v in view.items() if k not in ("notes", "assignee")}


async def remember_visitor(db: TenantDB, conversation_id: str, name: str | None, email: str | None) -> None:
    changes = {k: v for k, v in (("name", name), ("email", email and email.lower())) if v}
    if not changes:
        return
    conv = await db.conversations.find_one({"_id": parse_id(conversation_id)}, {"visitor_id": 1})
    if conv:
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {f"visitor_{k}": v for k, v in changes.items()}})
        await db.visitors.update_one({"visitor_id": conv["visitor_id"]}, {"$set": changes})


async def check_assignee(db: TenantDB, user_id: str | None) -> None:
    if user_id and not await db.members.find_one({"_id": parse_id(user_id, "This team member")}, {"_id": 1}):
        raise ApiError("This person is not in your team.", code="invalid_input", status=422, fields={"assignee_id": "Choose a team member."})
