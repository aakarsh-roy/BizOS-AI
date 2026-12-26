"""Who is calling, for which workspace, and what they may do."""

from dataclasses import dataclass, field
from datetime import timedelta

from fastapi import Depends, Query, Request, Response

from app.core.config import get_settings
from app.core.errors import ApiError, Forbidden
from app.core.security import SessionExpired, digest, issue_token, new_secret, read_token
from app.db import system
from app.db.tenant import TenantDB, now

ACCESS_COOKIE, REFRESH_COOKIE = "bz_access", "bz_refresh"
RANK = {"agent": 1, "admin": 2, "owner": 3}


@dataclass
class Ctx:
    """The signed-in person and their workspace. The workspace comes from the session, never from the request."""
    user: dict
    db: TenantDB
    ip: str = "-"

    @property
    def user_id(self) -> str:
        return str(self.user["_id"])

    @property
    def role(self) -> str:
        return self.user.get("role") or "agent"


@dataclass
class Page:
    page: int = 1
    page_size: int = 25
    skip: int = field(init=False)

    def __post_init__(self):
        self.skip = (self.page - 1) * self.page_size

    def wrap(self, items: list, total: int, **extra) -> dict:
        return {"items": items, "total": total, "page": self.page, "page_size": self.page_size, **extra}


def paging(page: int = Query(1, ge=1, le=10000), page_size: int = Query(25, ge=1, le=100)) -> Page:
    return Page(page, page_size)


async def current_user(request: Request) -> dict:
    token = request.cookies.get(ACCESS_COOKIE)
    if not token:
        raise SessionExpired("Please sign in.")
    claims = read_token("access", token)
    session = await system.get_session(claims.get("sid", ""))
    if not session or session["revoked"] or str(session["user_id"]) != claims["sub"]:
        raise SessionExpired()
    user = await system.user_by_id(claims["sub"])
    if not user or not user.get("is_active", True):
        raise SessionExpired()
    user["session_id"] = claims["sid"]
    return user


def member(min_role: str = "agent"):
    async def dep(request: Request, user: dict = Depends(current_user)) -> Ctx:
        if not user.get("company_id"):
            raise ApiError("Set up your workspace first.", code="no_workspace", status=409)
        if RANK.get(user.get("role") or "", 0) < RANK[min_role]:
            raise Forbidden("Only an admin can do this. Ask the owner of this workspace.")
        if get_settings().verification_required and not user.get("email_verified", True) and request.method != "GET":
            raise Forbidden("Confirm your email address first. We sent you a link.", code="email_unverified")
        from app.core.ratelimit import client_ip
        return Ctx(user=user, db=TenantDB(str(user["company_id"])), ip=client_ip(request))
    return dep


async def superadmin(user: dict = Depends(current_user)) -> dict:
    if not is_superadmin(user):
        raise Forbidden()
    return user


def is_superadmin(user: dict) -> bool:
    return user["email"] in get_settings().superadmins and user.get("email_verified", False)


# ── Cookies ────────────────────────────────────────────────────────────────
def set_cookies(response: Response, user_id: str, session_id: str, refresh: str | None) -> None:
    s = get_settings()
    ttl = timedelta(minutes=s.ACCESS_TOKEN_MINUTES)
    access = issue_token("access", {"sub": user_id, "sid": session_id}, ttl)
    response.set_cookie(ACCESS_COOKIE, access, max_age=int(ttl.total_seconds()), path="/api", httponly=True, secure=s.secure_cookies, samesite="lax")
    if refresh:
        response.set_cookie(REFRESH_COOKIE, refresh, max_age=s.REFRESH_TOKEN_DAYS * 86400, path="/api/auth", httponly=True, secure=s.secure_cookies, samesite="lax")


def clear_cookies(response: Response) -> None:
    s = get_settings()
    for name, path in ((ACCESS_COOKIE, "/api"), (REFRESH_COOKIE, "/api/auth")):
        response.delete_cookie(name, path=path, httponly=True, secure=s.secure_cookies, samesite="lax")


async def start_session(request: Request, response: Response, user: dict) -> None:
    from app.core.ratelimit import client_ip
    refresh = new_secret()
    session_id = await system.create_session({
        "user_id": user["_id"], "token_hash": digest(refresh), "used_hashes": [], "revoked": False,
        "expires_at": now() + timedelta(days=get_settings().REFRESH_TOKEN_DAYS), "created_at": now(),
        "user_agent": request.headers.get("user-agent", "")[:200], "ip": client_ip(request)})
    set_cookies(response, str(user["_id"]), session_id, refresh)
