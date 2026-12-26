"""Public REST API for customers' own systems. Authenticated with a workspace API key."""

from fastapi import APIRouter, Depends, Request
from pydantic import EmailStr, Field

from app.ai.engine import Turn, run_turn
from app.ai.provider import ModelError
from app.ai.tools import ToolContext
from app.api.auth import Body
from app.api.deps import Page, paging
from app.core.errors import ApiError, LimitReached
from app.core.ratelimit import limit
from app.core.security import SessionExpired, digest
from app.db import system
from app.db.tenant import TenantDB
from app.services import usage
from app.services.bot import get_bot
from app.services.records import create_ticket, lead_view, save_lead, ticket_view

router = APIRouter(prefix="/v1", tags=["public api"])


async def api_db(request: Request) -> TenantDB:
    scheme, _, key = request.headers.get("authorization", "").partition(" ")
    workspace_id = await system.workspace_id_for_api_key(digest(key)) if scheme.lower() == "bearer" and key.startswith("bk_") else None
    if not workspace_id:
        raise SessionExpired("Send a valid API key as a Bearer token.")
    await limit("api", workspace_id, 120)
    db = TenantDB(workspace_id)
    await usage.check_room(db, "integrations")
    return db


class Ask(Body):
    question: str = Field(min_length=2, max_length=2000)


class ApiLead(Body):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    phone: str | None = Field(None, max_length=25)
    interest: str | None = Field(None, max_length=1500)


class ApiTicket(Body):
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(min_length=2, max_length=5000)
    email: EmailStr | None = None
    name: str | None = Field(None, max_length=120)


@router.post("/answers")
async def ask(body: Ask, db: TenantDB = Depends(api_db)):
    """One question, one grounded answer with its sources. Nothing is stored as a conversation."""
    if not await usage.reserve_reply(db):
        raise LimitReached("The monthly limit of AI replies is used up.")
    bot, workspace = await get_bot(db), await db.workspace()
    ctx = ToolContext(db=db, conversation_id="", visitor_id="api", channel="api", allowed=["search_knowledge"], visitor_text=body.question)
    try:
        async for event in run_turn(Turn(ctx=ctx, bot=bot, business=workspace["name"], timezone=workspace.get("timezone") or "UTC", history=[], message=body.question)):
            if event["type"] == "result":
                result = event["result"]
    except ModelError:
        await usage.release_reply(db)
        raise ApiError("The answer could not be created. Please try again.", code="answer_failed", status=503) from None
    except Exception:
        await usage.release_reply(db)
        raise
    await usage.record_tokens(db, result.input_tokens, result.output_tokens)
    return {"answer": result.text, "answered": result.answered, "sources": result.sources}


@router.get("/leads")
async def leads(db: TenantDB = Depends(api_db), page: Page = Depends(paging)):
    rows = await db.leads.find({}).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    return page.wrap([lead_view(x, {}) for x in rows], await db.leads.count({}))


@router.post("/leads", status_code=201)
async def add_lead(body: ApiLead, db: TenantDB = Depends(api_db)):
    return {"lead": lead_view(await save_lead(db, name=body.name, email=body.email, phone=body.phone, interest=body.interest, source="manual"), {})}


@router.get("/tickets")
async def tickets(db: TenantDB = Depends(api_db), page: Page = Depends(paging)):
    rows = await db.tickets.find({}).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    return page.wrap([ticket_view(x, {}) for x in rows], await db.tickets.count({}))


@router.post("/tickets", status_code=201)
async def add_ticket(body: ApiTicket, db: TenantDB = Depends(api_db)):
    doc = await create_ticket(db, title=body.title, description=body.description, priority="medium", source="manual", requester={"name": body.name, "email": body.email})
    return {"ticket": ticket_view(doc, {})}
