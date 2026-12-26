"""Tickets and leads."""

import csv
import io
import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response
from pydantic import EmailStr, Field

from app.api.auth import Body
from app.api.deps import Ctx, Page, member, paging
from app.api.inbox import assignee_filter
from app.core.errors import Conflict
from app.db.tenant import now, text_search
from app.services.audit import record
from app.services.events import emit
from app.services.records import check_assignee, create_ticket, lead_view, people, save_lead, ticket_view

router = APIRouter(tags=["tickets and leads"])
Priority = Literal["low", "medium", "high", "urgent"]
TicketStatus = Literal["open", "in_progress", "resolved", "closed"]
LeadStatus = Literal["new", "contacted", "qualified", "won", "lost"]


class NewTicket(Body):
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(min_length=2, max_length=5000)
    priority: Priority = "medium"
    requester_name: str | None = Field(None, max_length=120)
    requester_email: EmailStr | None = None
    assignee_id: str | None = None


class EditTicket(Body):
    title: str | None = Field(None, min_length=2, max_length=200)
    description: str | None = Field(None, min_length=2, max_length=5000)
    priority: Priority | None = None
    status: TicketStatus | None = None
    assignee_id: str | None = None


class NewLead(Body):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    phone: str | None = Field(None, max_length=25)
    interest: str | None = Field(None, max_length=1500)


class EditLead(Body):
    name: str | None = Field(None, min_length=1, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(None, max_length=25)
    interest: str | None = Field(None, max_length=1500)
    status: LeadStatus | None = None
    assignee_id: str | None = None


class NewNote(Body):
    text: str = Field(min_length=1, max_length=2000)


def csv_response(name: str, head: list[str], rows: list[list]) -> Response:
    """Cells that a spreadsheet would run as a formula are quoted."""
    def safe(v) -> str:
        v = "" if v is None else str(v)
        return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") and not v[1:].replace(" ", "").isdigit() else v
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(head)
    w.writerows([[safe(c) for c in r] for r in rows])
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})


async def local_time(ctx: Ctx) -> Callable[[datetime], str]:
    """Times for a spreadsheet: a form it recognises as a date, on the clock of the business."""
    zone = ZoneInfo((await ctx.db.workspace()).get("timezone") or "UTC")
    return lambda t: t.astimezone(zone).strftime("%Y-%m-%d %H:%M")


def _changes(body: Body, nullable: set[str]) -> dict:
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None or k in nullable}
    if "assignee_id" in data:
        data["assigned_to"] = data.pop("assignee_id")
    return data


async def _note(col, item_id: str, body: NewNote, ctx: Ctx, what: str) -> dict:
    note = {"id": uuid.uuid4().hex, "text": body.text, "author": ctx.user["name"], "created_at": now()}
    doc = await col.get(item_id, what)
    if isinstance(doc.get("notes"), str) or doc.get("notes") is None:  # data from an earlier version
        old = [{"id": "imported", "text": doc["notes"], "author": "Imported", "created_at": doc["created_at"]}] if doc.get("notes") else []
        await col.update_one({"_id": doc["_id"]}, {"$set": {"notes": old}})
    return await col.update_by_id(item_id, {"$push": {"notes": note}, "$set": {"updated_at": now()}}, what)


# ── Tickets ────────────────────────────────────────────────────────────────
def ticket_query(ctx: Ctx = Depends(member()), status: TicketStatus | None = None, priority: Priority | None = None, assignee: str | None = None, q: str = Query("", max_length=100)) -> dict:
    query = ({"status": status} if status else {}) | ({"priority": priority} if priority else {}) | assignee_filter(assignee, ctx, "assigned_to")
    if q.strip():
        query |= text_search(q, ["title", "description", "requester.name", "requester.email"])
        digits = q.strip().upper().removeprefix("T-")
        if digits.isdigit() and len(digits) < 10:
            query["$or"].append({"number": int(digits)})
    return query


@router.get("/tickets")
async def list_tickets(ctx: Ctx = Depends(member()), page: Page = Depends(paging), query: dict = Depends(ticket_query)):
    rows = await ctx.db.tickets.find(query).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    names = await people(ctx.db)
    return page.wrap([ticket_view(t, names) for t in rows], await ctx.db.tickets.count(query))


@router.get("/tickets/export.csv")
async def export_tickets(ctx: Ctx = Depends(member()), query: dict = Depends(ticket_query)):
    names, local = await people(ctx.db), await local_time(ctx)
    rows = [ticket_view(t, names) async for t in ctx.db.tickets.find(query).sort("created_at", -1).limit(20000)]
    return csv_response("tickets.csv", ["Reference", "Title", "Description", "Priority", "Status", "Assigned to", "Name", "Email", "Created"],
                        [[t["reference"], t["title"], t["description"], t["priority"], t["status"].replace("_", " "), (t["assignee"] or {}).get("name"), t["requester"]["name"],
                          t["requester"]["email"], local(t["created_at"])] for t in rows])


@router.post("/tickets", status_code=201)
async def add_ticket(body: NewTicket, ctx: Ctx = Depends(member())):
    await check_assignee(ctx.db, body.assignee_id)
    doc = await create_ticket(ctx.db, title=body.title, description=body.description, priority=body.priority, source="manual", created_by=ctx.user_id,
                              requester={"name": body.requester_name, "email": body.requester_email}, assignee_id=body.assignee_id)
    return {"ticket": ticket_view(doc, await people(ctx.db))}


@router.get("/tickets/{ticket_id}")
async def get_ticket(ticket_id: str, ctx: Ctx = Depends(member())):
    return {"ticket": ticket_view(await ctx.db.tickets.get(ticket_id, "This ticket"), await people(ctx.db))}


@router.patch("/tickets/{ticket_id}")
async def edit_ticket(ticket_id: str, body: EditTicket, ctx: Ctx = Depends(member())):
    changes = _changes(body, {"assignee_id"})
    await check_assignee(ctx.db, changes.get("assigned_to"))
    view = ticket_view(await ctx.db.tickets.update_by_id(ticket_id, {"$set": changes | {"updated_at": now()}}, "This ticket"), await people(ctx.db))
    if changes:
        await emit(ctx.db, "ticket.updated", {k: v for k, v in view.items() if k != "notes"})
    return {"ticket": view}


@router.delete("/tickets/{ticket_id}")
async def delete_ticket(ticket_id: str, ctx: Ctx = Depends(member("admin"))):
    doc = await ctx.db.tickets.get(ticket_id, "This ticket")
    await ctx.db.tickets.delete_one({"_id": doc["_id"]})
    await record(ctx.db, ctx.user, "ticket.deleted", f"Deleted ticket T-{doc.get('number')}")
    return {"ok": True}


@router.post("/tickets/{ticket_id}/notes", status_code=201)
async def ticket_note(ticket_id: str, body: NewNote, ctx: Ctx = Depends(member())):
    return {"ticket": ticket_view(await _note(ctx.db.tickets, ticket_id, body, ctx, "This ticket"), await people(ctx.db))}


# ── Leads ──────────────────────────────────────────────────────────────────
def lead_query(ctx: Ctx = Depends(member()), status: LeadStatus | None = None, assignee: str | None = None, q: str = Query("", max_length=100)) -> dict:
    return ({"status": status} if status else {}) | assignee_filter(assignee, ctx, "assigned_to") | (text_search(q, ["name", "email", "phone", "interest"]) if q.strip() else {})


@router.get("/leads")
async def list_leads(ctx: Ctx = Depends(member()), page: Page = Depends(paging), query: dict = Depends(lead_query)):
    rows = await ctx.db.leads.find(query).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    names = await people(ctx.db)
    return page.wrap([lead_view(x, names) for x in rows], await ctx.db.leads.count(query))


@router.get("/leads/export.csv")
async def export_leads(ctx: Ctx = Depends(member()), query: dict = Depends(lead_query)):
    names, local = await people(ctx.db), await local_time(ctx)
    rows = [lead_view(x, names) async for x in ctx.db.leads.find(query).sort("created_at", -1).limit(20000)]
    return csv_response("leads.csv", ["Name", "Email", "Phone", "Interested in", "Status", "Assigned to", "Source", "Created"],
                        [[x["name"], x["email"], x["phone"], x["interest"], x["status"], (x["assignee"] or {}).get("name"), x["source"], local(x["created_at"])] for x in rows])


@router.post("/leads", status_code=201)
async def add_lead(body: NewLead, ctx: Ctx = Depends(member())):
    doc = await save_lead(ctx.db, name=body.name, email=body.email, phone=body.phone, interest=body.interest, source="manual")
    return {"lead": lead_view(doc, await people(ctx.db))}


@router.get("/leads/{lead_id}")
async def get_lead(lead_id: str, ctx: Ctx = Depends(member())):
    return {"lead": lead_view(await ctx.db.leads.get(lead_id, "This lead"), await people(ctx.db))}


@router.patch("/leads/{lead_id}")
async def edit_lead(lead_id: str, body: EditLead, ctx: Ctx = Depends(member())):
    changes = _changes(body, {"assignee_id", "phone", "interest"})
    await check_assignee(ctx.db, changes.get("assigned_to"))
    if changes.get("email"):
        changes["email"] = changes["email"].lower()
        other = await ctx.db.leads.find_one({"email": changes["email"]}, {"_id": 1})
        if other and str(other["_id"]) != lead_id:
            raise Conflict("Another lead already uses this email.", fields={"email": "Already used by another lead."})
    doc = await ctx.db.leads.update_by_id(lead_id, {"$set": changes | {"updated_at": now()}}, "This lead")
    return {"lead": lead_view(doc, await people(ctx.db))}


@router.delete("/leads/{lead_id}")
async def delete_lead(lead_id: str, ctx: Ctx = Depends(member("admin"))):
    doc = await ctx.db.leads.get(lead_id, "This lead")
    await ctx.db.leads.delete_one({"_id": doc["_id"]})
    await record(ctx.db, ctx.user, "lead.deleted", f"Deleted the lead {doc['name']}")
    return {"ok": True}


@router.post("/leads/{lead_id}/notes", status_code=201)
async def lead_note(lead_id: str, body: NewNote, ctx: Ctx = Depends(member())):
    return {"lead": lead_view(await _note(ctx.db.leads, lead_id, body, ctx, "This lead"), await people(ctx.db))}
