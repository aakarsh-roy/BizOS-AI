import secrets
from datetime import timedelta
from typing import Literal
from urllib.parse import urlsplit
from zoneinfo import available_timezones

from fastapi import APIRouter, Depends
from pydantic import EmailStr, Field, field_validator

from app.api.auth import Body, Name, workspace_view
from app.api.deps import Ctx, Page, current_user, member, paging
from app.core.config import get_settings
from app.core.errors import ApiError, Conflict, Forbidden
from app.core.ratelimit import limit
from app.core.security import digest, new_secret
from app.db import system
from app.db.tenant import TenantDB, now, parse_id
from app.services import usage
from app.services.audit import record
from app.services.bot import defaults
from app.services.email import queue_email

router = APIRouter(tags=["workspace"])
_ZONES = available_timezones()


def clean_url(value: str | None) -> str | None:
    if not value:
        return None
    value = value.strip()
    if "://" not in value:
        value = f"https://{value}"
    parts = urlsplit(value)
    parts.port  # noqa: B018  raises ValueError when it is not a valid port
    if parts.scheme not in ("http", "https") or not parts.hostname or ("." not in parts.hostname and parts.hostname != "localhost") or len(value) > 500 or parts.username:
        raise ValueError("Enter a full web address, for example https://yourshop.com")
    return value


class Notifications(Body):
    on_lead: bool = True
    on_ticket: bool = True
    on_handoff: bool = True
    weekly: bool = True
    recipients: list[EmailStr] = Field(default_factory=list, max_length=10)


class NewWorkspace(Body):
    name: Name
    website: str | None = None
    industry: str | None = Field(None, max_length=80)
    timezone: str = "Asia/Kolkata"

    _url = field_validator("website")(clean_url)

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        if v not in _ZONES:
            raise ValueError("Choose a time zone from the list.")
        return v


class EditWorkspace(NewWorkspace):
    name: Name | None = None  # type: ignore[assignment]
    timezone: str | None = None  # type: ignore[assignment]
    notifications: Notifications | None = None
    retention_days: int | None = Field(None, ge=7, le=3650)

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        return NewWorkspace._tz(v) if v else v


class ConfirmDelete(Body):
    confirm_name: str


class NewInvite(Body):
    email: EmailStr
    role: Literal["admin", "agent"]


class Role(Body):
    role: Literal["admin", "agent"]


@router.post("/workspace", status_code=201)
async def create_workspace(body: NewWorkspace, user: dict = Depends(current_user)):
    if user.get("company_id"):
        raise Conflict("You already have a workspace.")
    t = now()
    workspace_id = await system.create_workspace({
        "name": body.name, "website": body.website, "industry": body.industry, "timezone": body.timezone, "owner_id": str(user["_id"]),
        "plan": get_settings().default_plan, "kb_version": 0, "setup": {}, "created_at": t, "updated_at": t})
    if not await system.claim_workspace_slot(user["_id"], workspace_id):
        await system.delete_empty_workspace(workspace_id)
        raise Conflict("You already have a workspace.")
    db = TenantDB(workspace_id)
    await db.chatbots.insert({**defaults(body.name), "public_id": secrets.token_urlsafe(12), "created_at": t, "updated_at": t})
    await record(db, user, "workspace.created", f"Created {body.name}")
    return {"workspace": workspace_view(await db.workspace())}


@router.get("/workspace")
async def get_workspace(ctx: Ctx = Depends(member())):
    return {"workspace": workspace_view(await ctx.db.workspace())}


@router.patch("/workspace")
async def edit_workspace(body: EditWorkspace, ctx: Ctx = Depends(member("admin"))):
    changes = body.model_dump(exclude_unset=True)
    for key in ("name", "timezone", "notifications"):
        if changes.get(key, 0) is None:
            del changes[key]
    if "notifications" in changes:
        changes["notifications"] = body.notifications.model_dump()
    workspace = await ctx.db.update_workspace({"$set": changes | {"updated_at": now()}})
    if changes:
        await record(ctx.db, ctx.user, "workspace.updated", "Changed " + ", ".join(k.replace("_", " ") for k in changes))
    return {"workspace": workspace_view(workspace)}


@router.delete("/workspace")
async def delete_workspace(body: ConfirmDelete, ctx: Ctx = Depends(member("owner"))):
    workspace = await ctx.db.workspace()
    if body.confirm_name.strip() != workspace["name"].strip():
        raise ApiError("Type the workspace name exactly to delete it.", code="invalid_input", status=422, fields={"confirm_name": "Does not match."})
    billing = workspace.get("billing") or {}
    if billing.get("status") in ("active", "past_due") and not billing.get("cancel_at_period_end"):  # it would go on being charged
        raise Conflict("Cancel your paid plan first, then delete the workspace.")
    await ctx.db.destroy()
    return {"ok": True}


@router.get("/workspace/setup")
async def setup_status(ctx: Ctx = Depends(member())):
    workspace, bot = await ctx.db.workspace(), await ctx.db.chatbots.find_one({})
    ready = await ctx.db.sources.count({"status": "ready"})
    flags = workspace.get("setup") or {}
    return {"setup": {
        "knowledge_added": bool(ready or await ctx.db.sources.count({})), "knowledge_ready": bool(ready),
        "tested": bool(await ctx.db.conversations.find_one({}, {"_id": 1})), "customized": bool(flags.get("customized")),
        "installed": bool(bot and bot.get("last_seen_at")), "installed_on": bot.get("last_seen_url") if bot else None, "dismissed": bool(flags.get("dismissed"))}}


@router.post("/workspace/setup/dismiss")
async def dismiss_setup(ctx: Ctx = Depends(member("admin"))):
    await ctx.db.update_workspace({"$set": {"setup.dismissed": True}})
    return {"ok": True}


def _invite_view(i: dict) -> dict:
    return {"id": str(i["_id"]), "email": i["email"], "role": i["role"], "created_at": i["created_at"], "expires_at": i["expires_at"]}


@router.get("/team")
async def team(ctx: Ctx = Depends(member())):
    members = await ctx.db.members.find({}).sort("created_at", 1).to_list()
    invites = await ctx.db.invites.find({"expires_at": {"$gt": now()}}).to_list() if ctx.role != "agent" else []
    return {"members": [{"id": str(m["_id"]), "name": m["name"], "email": m["email"], "role": m.get("role"), "joined_at": m.get("joined_at") or m["created_at"]} for m in members],
            "invites": [_invite_view(i) for i in invites]}


@router.post("/team/invites", status_code=201)
async def invite(body: NewInvite, ctx: Ctx = Depends(member("admin"))):
    email = body.email.lower()
    if await system.user_by_email(email):
        raise Conflict("This person already has an account.", fields={"email": "Already has an account."})
    await limit("invite", ctx.db.workspace_id, 30, 3600, "You have sent many invitations in a short time. Please try again in an hour.")
    await ctx.db.invites.delete_many({"email": email})
    await usage.check_room(ctx.db, "members")
    token, mail_token, t = new_secret(), new_secret(), now()
    doc = {"email": email, "role": body.role, "token_hash": digest(token), "mail_hash": digest(mail_token), "invited_by": ctx.user["name"], "created_at": t, "expires_at": t + timedelta(days=7)}
    doc["_id"] = await ctx.db.invites.insert(doc)
    url = f"{get_settings().app_url}/invite?token="
    name = (await ctx.db.workspace())["name"]
    await queue_email(email, f"{ctx.user['name']} invited you to {name}", [f"You have been invited to help answer visitors of {name}. The link works for seven days."],
                      ("Accept invitation", url + mail_token), ctx.db.workspace_id)
    await record(ctx.db, ctx.user, "team.invited", f"Invited {email} as {body.role}")
    return {"invite": _invite_view(doc), "invite_url": url + token}


@router.delete("/team/invites/{invite_id}")
async def cancel_invite(invite_id: str, ctx: Ctx = Depends(member("admin"))):
    doc = await ctx.db.invites.get(invite_id, "This invitation")
    await ctx.db.invites.delete_one({"_id": doc["_id"]})
    await record(ctx.db, ctx.user, "team.invite_cancelled", f"Cancelled the invitation for {doc['email']}")
    return {"ok": True}


async def _editable_member(ctx: Ctx, member_id: str) -> dict:
    target = await ctx.db.members.get(member_id, "This team member")
    if target.get("role") == "owner":
        raise Forbidden("The owner cannot be changed here.")
    return target


@router.patch("/team/members/{member_id}")
async def change_role(member_id: str, body: Role, ctx: Ctx = Depends(member("admin"))):
    target = await _editable_member(ctx, member_id)
    await ctx.db.members.update_one({"_id": target["_id"]}, {"$set": {"role": body.role}})
    await record(ctx.db, ctx.user, "team.role_changed", f"{target['name']} is now {body.role}")
    return {"ok": True}


@router.delete("/team/members/{member_id}")
async def remove_member(member_id: str, ctx: Ctx = Depends(member("admin"))):
    target = await _editable_member(ctx, member_id)
    await ctx.db.conversations.update_many({"assignee_id": member_id}, {"$set": {"assignee_id": None}})
    for col in (ctx.db.tickets, ctx.db.leads):
        await col.update_many({"assigned_to": member_id}, {"$set": {"assigned_to": None}})
    await ctx.db.members.delete_one({"_id": parse_id(member_id)})
    await system.revoke_sessions({"user_id": target["_id"]})
    await record(ctx.db, ctx.user, "team.removed", f"Removed {target['name']}")
    return {"ok": True}


@router.get("/audit-log")
async def audit_log(ctx: Ctx = Depends(member("admin")), page: Page = Depends(paging)):
    rows = await ctx.db.audit.find({}).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    return page.wrap([{"id": str(r["_id"]), "actor": r["actor"], "action": r["action"], "summary": r["summary"], "created_at": r["created_at"]} for r in rows],
                     await ctx.db.audit.count({}))
