"""Actions the bot can take. Arguments are validated here; the workspace comes from the session, never from the model."""

import json
import re
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationError, field_validator

from app.core.logging import get_logger
from app.db.tenant import TenantDB
from app.knowledge.retrieve import Hit, retrieve

log = get_logger("ai.tools")


@dataclass
class ToolContext:
    """Set by the server for each turn."""
    db: TenantDB
    conversation_id: str
    visitor_id: str
    channel: str
    allowed: list[str]
    visitor_text: str  # everything the visitor has typed in this conversation
    message: str = ""  # the latest one
    test: bool = False
    handoff_requested: bool = False
    hits: list[Hit] = field(default_factory=list)
    actions: list[dict] = field(default_factory=list)


class _Args(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


class SearchArgs(_Args):
    query: str = Field(min_length=2, max_length=300)


class TicketArgs(_Args):
    title: str = Field(min_length=3, max_length=150)
    description: str = Field(min_length=5, max_length=3000)
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    name: str | None = Field(None, max_length=120)
    email: EmailStr | None = None

    @field_validator("email", "name", mode="before")
    @classmethod
    def _blank(cls, v):
        return v or None


class LeadArgs(_Args):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    phone: str | None = Field(None, max_length=25, pattern=r"^[+\d][\d\s().-]{5,24}$")
    interest: str | None = Field(None, max_length=1000)

    @field_validator("phone", "interest", mode="before")
    @classmethod
    def _blank(cls, v):
        return v or None


class HandoffArgs(_Args):
    reason: str = Field("", max_length=500)


def _p(**props) -> dict:
    required = [k for k, v in props.items() if not v.pop("optional", False)]
    return {"type": "object", "properties": props, "required": required}


_S = {"type": "string"}
SPECS: dict[str, tuple[type[_Args], str, dict]] = {
    "search_knowledge": (SearchArgs, "Search the business's documents again with different words. Use when the passages given do not answer the question.",
                         _p(query=_S | {"description": "What to look for"})),
    "create_ticket": (TicketArgs, "Record a problem or request for the team. Use after the visitor has described the problem and agreed to have it recorded.",
                      _p(title=_S | {"description": "Short summary"}, description=_S | {"description": "Details in the visitor's words"},
                         priority={"type": "string", "enum": ["low", "medium", "high", "urgent"], "optional": True},
                         name=_S | {"optional": True}, email=_S | {"description": "Only if the visitor typed it", "optional": True})),
    "save_lead": (LeadArgs, "Save the visitor's contact details so the team can follow up. Use only when the visitor has typed their name and email in this chat.",
                  _p(name=dict(_S), email=dict(_S), phone=_S | {"optional": True}, interest=_S | {"description": "What they are interested in", "optional": True})),
    "request_human": (HandoffArgs, "Pass the chat to a person on the team. Use when the visitor asks for a person, is upset, or cannot be helped here.",
                      _p(reason=_S | {"optional": True})),
}


def allowed_tools(actions: dict) -> list[str]:
    names = ["search_knowledge"]
    if actions.get("tickets"):
        names.append("create_ticket")
    if actions.get("leads"):
        names.append("save_lead")
    if actions.get("handoff"):
        names.append("request_human")
    return names


def definitions(names: list[str]) -> list[dict]:
    return [{"name": n, "description": SPECS[n][1], "parameters": SPECS[n][2]} for n in names]


_ASKS = re.compile(r"\?\s*$|^\W*(what|when|where|which|who|why|how|do|does|did|is|are|can|could|will|would|kya|kab|kaise|kitn\w+|kahan|kaun)\b", re.I)
_WANTS_TEAM = re.compile(
    r"\b(ticket|complain\w*|report\w*|record|log|problem|issue|broken|damaged|defective|faulty|wrong|missing|not working|stopped working|refund me|help me|forward|pass (it|this|that|my)|"
    r"tell (them|the team)|let (them|the team) know|person|human|agent|someone|somebody|anyone|anybody|staff|manager|owner|representative|call me|contact me|talk|speak|insaan|shikayat|kharab|baat)\b"
    r"|शिकायत|खराब|टूट|इंसान|बात|समस्या", re.I)


def _only_a_question(message: str) -> bool:
    """True for "What is the price?". Opening a ticket or calling a person then needs the visitor's yes first."""
    return bool(_ASKS.search(message)) and not _WANTS_TEAM.search(message)


async def run_tool(ctx: ToolContext, name: str, raw_args: str) -> dict:
    """Validate, authorize and run one tool call. The result goes back to the model, never straight to the visitor."""
    if name not in ctx.allowed or name not in SPECS:
        log.warning("tool call refused", extra={"tool": name[:60]})
        return {"ok": False, "error": "This action is not available."}
    if name in ("create_ticket", "request_human") and _only_a_question(ctx.message):
        return {"ok": False, "error": "The visitor only asked a question and did not ask for this. Answer it, or say you do not know and offer to pass it on."}
    args: Any
    try:
        args = SPECS[name][0].model_validate(json.loads(raw_args or "{}"))
    except (ValidationError, ValueError) as exc:
        fields = [str(e["loc"][-1]) for e in exc.errors() if e["loc"]] if isinstance(exc, ValidationError) else ["arguments"]
        return {"ok": False, "error": f"Missing or invalid: {', '.join(dict.fromkeys(fields)) or 'arguments'}. Ask the visitor for it."}
    # Contact details must come from the visitor, not from the model's imagination or from a document.
    email = getattr(args, "email", None)
    if email and email.lower() not in ctx.visitor_text.lower():
        return {"ok": False, "error": "The visitor has not typed this email address. Ask them for it."}
    phone = getattr(args, "phone", None)
    if phone and "".join(filter(str.isdigit, phone)) not in "".join(filter(str.isdigit, ctx.visitor_text)):
        args.phone = None
    try:
        return await _HANDLERS[name](ctx, args)
    except Exception:
        log.exception("tool failed", extra={"tool": name})
        return {"ok": False, "error": "This did not work. Apologise and offer the contact form."}


async def _search(ctx: ToolContext, args: SearchArgs) -> dict:
    known = {h.id for h in ctx.hits}
    fresh = [h for h in await retrieve(ctx.db, [args.query]) if h.id not in known][:4]
    start = len(ctx.hits)
    ctx.hits += fresh
    if not fresh:
        return {"ok": True, "passages": [], "note": "Nothing more was found."}
    return {"ok": True, "passages": [{"n": start + i + 1, "title": h.title, "text": h.text} for i, h in enumerate(fresh)]}


def _done(ctx: ToolContext, kind: str, reference: str | None) -> None:
    ctx.actions.append({"type": kind, "reference": reference})


async def _ticket(ctx: ToolContext, args: TicketArgs) -> dict:
    if any(a["type"] == "ticket_created" for a in ctx.actions):
        return {"ok": False, "error": "A ticket was already created for this message."}
    from app.services.records import create_ticket
    if ctx.test:
        _done(ctx, "ticket_created", "T-TEST")
        return {"ok": True, "reference": "T-TEST", "note": "Test chat: nothing was saved."}
    ticket = await create_ticket(ctx.db, title=args.title, description=args.description, priority=args.priority, source="chatbot",
                                 requester={"name": args.name, "email": args.email}, conversation_id=ctx.conversation_id)
    _done(ctx, "ticket_created", f"T-{ticket['number']}")
    return {"ok": True, "reference": f"T-{ticket['number']}"}


async def _lead(ctx: ToolContext, args: LeadArgs) -> dict:
    from app.services.records import save_lead
    if ctx.test:
        _done(ctx, "lead_saved", None)
        return {"ok": True, "note": "Test chat: nothing was saved."}
    # The answer never reveals whether this address was already known.
    await save_lead(ctx.db, name=args.name, email=args.email, phone=args.phone, interest=args.interest, source="chatbot",
                    conversation_id=ctx.conversation_id, visitor_id=ctx.visitor_id)
    _done(ctx, "lead_saved", None)
    return {"ok": True}


async def _handoff(ctx: ToolContext, args: HandoffArgs) -> dict:
    ctx.handoff_requested = True
    _done(ctx, "handoff_requested", None)
    return {"ok": True, "note": "The team has been told. Tell the visitor a person will reply here."}


_HANDLERS: dict[str, Any] = {"search_knowledge": _search, "create_ticket": _ticket, "save_lead": _lead, "request_human": _handoff}
