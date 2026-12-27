from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field
from pymongo.errors import DuplicateKeyError

from app.api.deps import REFRESH_COOKIE, clear_cookies, current_user, is_superadmin, set_cookies, start_session
from app.core.config import get_settings
from app.core.errors import ApiError, Conflict, Forbidden, TooManyRequests
from app.core.ratelimit import client_ip, limit
from app.core.security import SessionExpired, digest, hash_password, new_secret, verify_password
from app.db import system
from app.db.tenant import TenantDB, now
from app.services.audit import record
from app.services.email import queue_email
from app.services.plans import plan_of

router = APIRouter(prefix="/auth", tags=["auth"])
FAILS, WINDOW = 8, 900
_COMMON = {"password123", "1234567890", "qwertyuiop", "password1234", "0123456789", "iloveyou12", "1111111111", "admin12345", "welcome123"}


def _strong(value: str) -> str:
    if value.lower() in _COMMON or len(set(value)) < 4:
        raise ValueError("This password is too easy to guess.")
    return value


Password = Annotated[str, Field(min_length=10, max_length=128), AfterValidator(_strong)]
Name = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[^<>\x00-\x1f]+$")]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Register(Body):
    name: Name
    email: EmailStr
    password: Password


class Login(Body):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class Token(Body):
    token: str = Field(min_length=20, max_length=100)


class Email(Body):
    email: EmailStr


class Reset(Token):
    password: Password


class ChangePassword(Body):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class Profile(Body):
    name: Name


class AcceptInvite(Token):
    name: Name
    password: Password


def user_view(u: dict) -> dict:
    return {"id": str(u["_id"]), "name": u["name"], "email": u["email"], "role": u.get("role") if u.get("company_id") else None,
            # Without SMTP nobody receives a link, so nobody is asked to confirm.
            "email_verified": u.get("email_verified", True) or not get_settings().verification_required, "is_superadmin": is_superadmin(u)}


def workspace_view(w: dict) -> dict:
    prefs = w.get("notifications") or {}
    return {"id": str(w["_id"]), "name": w["name"], "website": w.get("website"), "industry": w.get("industry"), "timezone": w.get("timezone") or "Asia/Kolkata",
            "plan": plan_of(w).id, "plan_features": [f for f in ("resync", "integrations", "hide_brand") if getattr(plan_of(w), f)], "retention_days": w.get("retention_days"), "is_demo": bool(w.get("is_demo")),
            "notifications": {"on_lead": prefs.get("on_lead", True), "on_ticket": prefs.get("on_ticket", True), "on_handoff": prefs.get("on_handoff", True), "weekly": prefs.get("weekly", True),
                              "recipients": prefs.get("recipients") or []}, "created_at": w["created_at"]}


async def _send_verification(user: dict) -> None:
    token = new_secret()
    await system.save_link("verify", digest(token), {"user_id": str(user["_id"]), "email": user["email"]}, timedelta(days=2))
    await queue_email(user["email"], "Confirm your email address", [f"Hi {user['name']},", "Please confirm this address to finish setting up your account. The link works for two days."],
                      ("Confirm email", f"{get_settings().app_url}/verify-email?token={token}"))


@router.post("/register", status_code=201)
async def register(body: Register, request: Request, response: Response):
    if not get_settings().SIGNUP_ENABLED:
        raise Forbidden("New accounts are by invitation only.", code="signup_disabled")
    await limit("register", client_ip(request), 10, 3600)
    t = now()
    try:
        user = await system.create_user({"name": body.name, "email": body.email.lower(), "password_hash": await hash_password(body.password), "role": None,
                                         "company_id": None, "is_active": True, "email_verified": False, "created_at": t, "updated_at": t})
    except DuplicateKeyError:
        raise Conflict("An account with this email already exists. Sign in instead.", fields={"email": "Already registered."}) from None
    await _send_verification(user)
    await start_session(request, response, user)
    return {"user": user_view(user)}


@router.post("/login")
async def login(body: Login, request: Request, response: Response):
    email, ip = body.email.lower(), client_ip(request)
    # Counted per person and address, plus a wider limit per account and per address against spread-out guessing.
    # Counted before the password is checked, so many guesses sent at once cannot all pass. The account comes last:
    # an address that is already blocked must not use up the attempts of the real owner elsewhere.
    keys = [(f"login:{email}:{ip}", FAILS), (f"login-ip:{ip}", FAILS * 10), (f"login:{email}", FAILS * 6)]
    for key, most in keys:
        count, retry = await system.hit_counter(key, WINDOW)
        if count > most:
            raise TooManyRequests(retry, "Too many failed attempts. Wait a few minutes or reset your password.")
    user = await system.user_by_email(email)
    if not await verify_password(body.password, user["password_hash"] if user else None) or not user or not user.get("is_active", True):
        raise ApiError("The email or password is not correct.", code="invalid_credentials", status=401)
    await system.clear_counter(keys[0][0], WINDOW)
    for key, _ in keys[1:]:
        await system.undo_hit(key, WINDOW)
    await start_session(request, response, user)
    return {"user": user_view(user)}


@router.post("/refresh")
async def refresh(request: Request, response: Response):
    token = request.cookies.get(REFRESH_COOKIE)
    if not token:
        raise SessionExpired()
    fresh: str | None = new_secret()
    session = await system.rotate_session(digest(token), digest(fresh or ""), now() + timedelta(days=get_settings().REFRESH_TOKEN_DAYS))
    if session is None:
        used = await system.session_by_used_hash(digest(token))
        if used and not used["revoked"]:
            # Two tabs refreshing together is normal; an old token appearing later means it was copied.
            if used.get("previous_hash") == digest(token) and now() - used["rotated_at"] < timedelta(seconds=20):
                session, fresh = used, None
            else:
                await system.revoke_sessions({"_id": used["_id"]})
    user = await system.user_by_id(str(session["user_id"])) if session else None
    if not session or not user or not user.get("is_active", True):
        raise SessionExpired()
    set_cookies(response, str(user["_id"]), str(session["_id"]), fresh)
    return {"user": user_view(user)}


@router.post("/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(REFRESH_COOKIE)
    if token:
        await system.revoke_sessions({"$or": [{"token_hash": digest(token)}, {"used_hashes": digest(token)}]})
    clear_cookies(response)
    return {"ok": True}


@router.get("/me")
async def me(user: dict = Depends(current_user)):
    workspace = workspace_view(await TenantDB(str(user["company_id"])).workspace()) if user.get("company_id") else None
    return {"user": user_view(user), "workspace": workspace}


@router.patch("/me")
async def update_me(body: Profile, user: dict = Depends(current_user)):
    return {"user": user_view(await system.update_user(user["_id"], {"name": body.name}) or user)}


@router.post("/change-password")
async def change_password(body: ChangePassword, user: dict = Depends(current_user)):
    await limit("change-password", str(user["_id"]), 10, 900)
    if not await verify_password(body.current_password, user["password_hash"]):
        raise ApiError("Your current password is not correct.", code="invalid_input", status=422, fields={"current_password": "Not correct."})
    await system.update_user(user["_id"], {"password_hash": await hash_password(body.new_password)})
    from bson import ObjectId
    await system.revoke_sessions({"user_id": user["_id"], "_id": {"$ne": ObjectId(user["session_id"])}})
    return {"ok": True}


@router.post("/verify-email")
async def verify_email(body: Token, request: Request):
    await limit("link", client_ip(request), 30, 900)
    data = await system.use_link("verify", digest(body.token))
    user = await system.user_by_id(data["user_id"]) if data else None
    if not data or not user or user["email"] != data["email"]:
        raise ApiError("This link has expired or was already used. Ask for a new one.", code="invalid_link")
    await system.update_user(user["_id"], {"email_verified": True})
    return {"ok": True}


@router.post("/resend-verification")
async def resend_verification(user: dict = Depends(current_user)):
    await limit("resend", str(user["_id"]), 3, 900)
    if not user.get("email_verified", True):
        await _send_verification(user)
    return {"ok": True}


@router.post("/forgot-password")
async def forgot_password(body: Email, request: Request):
    await limit("forgot-ip", client_ip(request), 20, 3600)
    await limit("forgot", body.email.lower(), 4, 3600)
    user = await system.user_by_email(body.email)
    if user:
        token = new_secret()
        await system.save_link("reset", digest(token), {"user_id": str(user["_id"])}, timedelta(hours=1))
        await queue_email(user["email"], "Reset your password", ["Use this link to choose a new password. It works for one hour.",
                                                                "If you did not ask for this, you can ignore this email."],
                          ("Choose a new password", f"{get_settings().app_url}/reset-password?token={token}"))
    return {"ok": True}


@router.post("/reset-password")
async def reset_password(body: Reset, request: Request):
    await limit("link", client_ip(request), 30, 900)
    data = await system.use_link("reset", digest(body.token))
    user = await system.user_by_id(data["user_id"]) if data else None
    if not user:
        raise ApiError("This link has expired or was already used. Ask for a new one.", code="invalid_link")
    # Opening the link proves the address is theirs.
    await system.update_user(user["_id"], {"password_hash": await hash_password(body.password), "email_verified": True})
    await system.revoke_sessions({"user_id": user["_id"]})
    for key in (f"login:{user['email']}:{client_ip(request)}", f"login:{user['email']}"):
        await system.clear_counter(key, WINDOW)  # the sign-in message offers this way out
    return {"ok": True}


async def _invite(token: str) -> dict:
    invite = await system.invite_by_hash(digest(token))
    if not invite:
        raise ApiError("This invitation has expired or was withdrawn. Ask for a new one.", code="invalid_link")
    return invite


@router.get("/invite/{token}")
async def view_invite(token: str, request: Request):
    await limit("link", client_ip(request), 30, 900)
    invite = await _invite(token)
    workspace = await TenantDB(invite["company_id"]).workspace()
    return {"email": invite["email"], "role": invite["role"], "workspace_name": workspace["name"], "invited_by": invite["invited_by"]}


@router.post("/accept-invite")
async def accept_invite(body: AcceptInvite, request: Request, response: Response):
    await limit("link", client_ip(request), 30, 900)
    invite = await _invite(body.token)
    if await system.user_by_email(invite["email"]):
        raise Conflict("This email already has an account. Use a different address for this team.")
    db, t = TenantDB(invite["company_id"]), now()
    if not await db.invites.delete_one({"_id": invite["_id"]}):
        raise ApiError("This invitation was already used.", code="invalid_link")
    # The inviter also sees a link, so only the one that was emailed proves who owns the address.
    proven = invite.get("mail_hash") == digest(body.token)
    user = await system.create_user({"name": body.name, "email": invite["email"], "password_hash": await hash_password(body.password), "role": invite["role"],
                                     "company_id": invite["company_id"], "is_active": True, "email_verified": proven, "joined_at": t, "created_at": t, "updated_at": t})
    await record(db, user, "team.joined", f"{user['name']} joined as {invite['role']}")
    if not proven:
        await _send_verification(user)
    await start_session(request, response, user)
    return {"user": user_view(user)}
