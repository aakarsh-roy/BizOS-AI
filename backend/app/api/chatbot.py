import asyncio
import io
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Response, UploadFile
from pydantic import Field, field_validator, model_validator

from app.ai.provider import get_model
from app.api.auth import Body
from app.api.deps import Ctx, member
from app.api.workspace import clean_url
from app.core.config import get_settings
from app.core.errors import ApiError, NotFound
from app.db import system
from app.db.tenant import TenantDB, now
from app.services.audit import record
from app.services.bot import bot_view, get_bot, logo_url

router = APIRouter(tags=["chatbot"])
LOGO_BYTES = 512 * 1024
Clock = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$|^24:00$")


class Actions(Body):
    leads: bool | None = None
    tickets: bool | None = None
    handoff: bool | None = None


class Appearance(Body):
    color: str | None = Field(None, pattern=r"^#[0-9a-fA-F]{6}$")
    position: Literal["left", "right"] | None = None
    theme: Literal["light", "dark", "auto"] | None = None
    logo_url: str | None = None  # read-only here; accepted so a full object can be sent back


class Greeting(Body):
    enabled: bool | None = None
    delay_seconds: int | None = Field(None, ge=0, le=300)
    text: str | None = Field(None, min_length=1, max_length=200)


class Consent(Body):
    enabled: bool | None = None
    text: str | None = Field(None, min_length=1, max_length=500)
    privacy_url: str | None = None
    _url = field_validator("privacy_url")(clean_url)


class DayHours(Body):
    open: str = Clock
    close: str = Clock

    @model_validator(mode="after")
    def _order(self):
        # An earlier closing time means after midnight: 18:00 to 01:00.
        if self.open == self.close:
            raise ValueError("Opening and closing time cannot be the same.")
        return self


class Hours(Body):
    enabled: bool | None = None
    away_message: str | None = Field(None, min_length=1, max_length=300)
    days: dict[Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"], DayHours | None] | None = None


class BotUpdate(Body):
    name: str | None = Field(None, min_length=1, max_length=50)
    welcome_message: str | None = Field(None, min_length=1, max_length=500)
    tone: Literal["friendly", "professional", "concise"] | None = None
    instructions: str | None = Field(None, max_length=4000)
    actions: Actions | None = None
    appearance: Appearance | None = None
    suggested_questions: list[str] | None = Field(None, max_length=4)
    allowed_origins: list[str] | None = Field(None, max_length=20)
    greeting: Greeting | None = None
    consent: Consent | None = None
    hours: Hours | None = None
    booking_url: str | None = None
    whatsapp_number: str | None = Field(None, max_length=20)
    show_powered_by: bool | None = None

    _url = field_validator("booking_url")(clean_url)

    @field_validator("suggested_questions")
    @classmethod
    def _questions(cls, v):
        v = [q.strip() for q in v or [] if q.strip()]
        if any(len(q) > 100 for q in v):
            raise ValueError("Use at most 100 characters per question.")
        return v

    @field_validator("whatsapp_number")
    @classmethod
    def _phone(cls, v):
        digits = "".join(c for c in v or "" if c.isdigit())
        if not v or not v.strip():
            return None
        if not 8 <= len(digits) <= 15:
            raise ValueError("Enter the number with country code, for example +91 98765 43210.")
        return f"+{digits}"

    @field_validator("allowed_origins")
    @classmethod
    def _origins(cls, v):
        out = []
        for item in v or []:
            if not item.strip():
                continue
            parts = urlsplit(clean_url(item) or "")
            out.append(f"{parts.scheme}://{parts.netloc.lower()}")
        return list(dict.fromkeys(out))


@router.get("/chatbot")
async def read_bot(ctx: Ctx = Depends(member())):
    return {"chatbot": bot_view(await get_bot(ctx.db)), "engine": {"mode": get_model().mode}}


@router.put("/chatbot")
async def update_bot(body: BotUpdate, ctx: Ctx = Depends(member("admin"))):
    await get_bot(ctx.db)
    nullable = {"booking_url", "whatsapp_number"}
    changes: dict = {}
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is None and key not in nullable:
            continue
        if isinstance(value, dict):
            for inner, v in value.items():
                if inner == "logo_url" or (v is None and inner != "privacy_url"):
                    continue
                if inner == "days":
                    changes |= {f"hours.days.{d}": h for d, h in v.items()}
                else:
                    changes[f"{key}.{inner}"] = v
        else:
            changes[key] = value
    if changes:
        # Write whole objects, so chatbots saved by earlier versions gain the complete structure.
        bot = await get_bot(ctx.db)
        merged = {k: bot[k] for k in ("actions", "appearance", "greeting", "consent", "hours")}
        flat = {}
        for path, v in changes.items():
            head, *rest = path.split(".")
            if rest:
                node = merged[head]
                for part in rest[:-1]:
                    node = node.setdefault(part, {})
                node[rest[-1]] = v
                flat[head] = merged[head]
            else:
                flat[path] = v
        await ctx.db.chatbots.update_one({}, {"$set": flat | {"updated_at": now()}})
        await ctx.db.update_workspace({"$set": {"setup.customized": True}})
        await record(ctx.db, ctx.user, "chatbot.updated", "Changed " + ", ".join(sorted({p.split(".")[0].replace("_", " ") for p in changes})))
    return {"chatbot": bot_view(await get_bot(ctx.db)), "engine": {"mode": get_model().mode}}


def _safe_logo(data: bytes) -> bytes:
    """Decode and write the picture again, so only pixels are kept."""
    from PIL import Image, UnidentifiedImageError
    Image.MAX_IMAGE_PIXELS = 20_000_000
    try:
        with Image.open(io.BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as img:
            if img.width * img.height > Image.MAX_IMAGE_PIXELS:
                raise ApiError("This picture is too large. Use one under 4000 pixels wide.")
            small = img.convert("RGBA")
            small.thumbnail((256, 256))
            out = io.BytesIO()
            small.save(out, "PNG", optimize=True)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise ApiError("Upload a PNG, JPEG or WebP picture.", code="invalid_file") from None


@router.post("/chatbot/logo")
async def upload_logo(file: UploadFile, ctx: Ctx = Depends(member("admin"))):
    data = await file.read(LOGO_BYTES + 1)
    if len(data) > LOGO_BYTES:
        raise ApiError("Use a picture smaller than 512 KB.", code="too_large", status=413)
    bot = await get_bot(ctx.db)
    old = bot["appearance"].get("logo_id")
    file_id = await ctx.db.save_file(await asyncio.to_thread(_safe_logo, data), "logo.png", "image/png", "logo")
    await ctx.db.chatbots.update_one({}, {"$set": {"appearance": bot["appearance"] | {"logo_id": file_id}, "updated_at": now()}})
    await ctx.db.delete_file(old)
    await record(ctx.db, ctx.user, "chatbot.updated", "Changed the logo")
    return {"logo_url": logo_url(await get_bot(ctx.db))}


@router.delete("/chatbot/logo")
async def remove_logo(ctx: Ctx = Depends(member("admin"))):
    bot = await get_bot(ctx.db)
    await ctx.db.delete_file(bot["appearance"].get("logo_id"))
    await ctx.db.chatbots.update_one({}, {"$set": {"appearance": bot["appearance"] | {"logo_id": None}, "updated_at": now()}})
    await record(ctx.db, ctx.user, "chatbot.updated", "Removed the logo")
    return {"ok": True}


@router.get("/chatbot/install")
async def install(ctx: Ctx = Depends(member())):
    bot = await get_bot(ctx.db)
    return {"snippet": f'<script src="{get_settings().app_url}/widget.js" data-bot="{bot["public_id"]}" async></script>',
            "last_seen_at": bot.get("last_seen_at"), "last_seen_url": bot.get("last_seen_url")}


# ── Public ─────────────────────────────────────────────────────────────────
@router.get("/public/brand")
async def brand():
    s = get_settings()
    return {"name": s.BRAND_NAME, "logo_url": s.BRAND_LOGO_URL or None, "color": s.BRAND_COLOR, "support_email": s.BRAND_SUPPORT_EMAIL or None,
            "powered_by_text": s.BRAND_POWERED_BY_TEXT or f"Powered by {s.BRAND_NAME}", "powered_by_url": s.BRAND_POWERED_BY_URL or s.app_url,
            "demo_bot_id": await system.demo_bot_id(), "signup_enabled": s.SIGNUP_ENABLED}


@router.get("/public/logo/{file_id}")
async def public_logo(file_id: str):
    workspace_id = await system.workspace_id_for_logo(file_id)
    if not workspace_id:
        raise NotFound("This picture")
    meta, data = await TenantDB(workspace_id).read_file(file_id)
    return Response(data, media_type=meta["content_type"], headers={"Cache-Control": "public, max-age=86400, immutable", "Cross-Origin-Resource-Policy": "cross-origin"})
