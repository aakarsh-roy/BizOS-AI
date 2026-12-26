"""The workspace's single chatbot: defaults, views and partial updates."""

import secrets

from app.core.config import get_settings
from app.db.tenant import TenantDB, now
from app.services.plans import plan_of

WEEK = {d: {"open": "09:00", "close": "18:00"} for d in ("mon", "tue", "wed", "thu", "fri", "sat")} | {"sun": None}


def defaults(name: str) -> dict:
    return {
        "name": f"{name} Assistant"[:50], "welcome_message": f"Hi! Ask me anything about {name}."[:300], "tone": "friendly", "instructions": "",
        "actions": {"leads": True, "tickets": True, "handoff": True},
        "appearance": {"color": "#0f6b4f", "position": "right", "theme": "light", "logo_id": None},
        "suggested_questions": [], "allowed_origins": [],
        "greeting": {"enabled": False, "delay_seconds": 8, "text": "Have a question? I can help."},
        "consent": {"enabled": False, "text": "I agree that this chat is stored so the team can help me.", "privacy_url": None},
        "hours": {"enabled": False, "away_message": "We are closed right now. Leave your details and we will reply when we open.", "days": WEEK},
        "booking_url": None, "whatsapp_number": None, "show_powered_by": True,
    }


def complete(doc: dict, name: str = "Website") -> dict:
    """Fill settings that older chatbots do not have."""
    out = defaults(name)
    for key, value in doc.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict) and key != "days":
            out[key] = out[key] | value
        elif value is not None or key not in out:
            out[key] = value
    if "enabled_actions" in doc and "actions" not in doc:
        old = doc["enabled_actions"]
        out["actions"] = {"leads": old.get("lead_capture", True), "tickets": old.get("ticket_creation", True), "handoff": True}
    if doc.get("system_instructions") and not doc.get("instructions"):
        out["instructions"] = doc["system_instructions"]
    if doc.get("widget_color") and "appearance" not in doc:
        out["appearance"]["color"] = doc["widget_color"]
    return out


async def get_bot(db: TenantDB) -> dict:
    doc = await db.chatbots.find_one({})
    if not doc:
        t = now()
        name = (await db.workspace())["name"]
        await db.chatbots.update_one({}, {"$setOnInsert": {**defaults(name), "public_id": secrets.token_urlsafe(12), "created_at": t, "updated_at": t}}, upsert=True)
        doc = await db.chatbots.find_one({}) or {}
    return complete(doc)


def logo_url(bot: dict) -> str | None:
    file_id = bot["appearance"].get("logo_id")
    return f"/api/public/logo/{file_id}" if file_id else None


def bot_view(bot: dict) -> dict:
    keys = ("public_id", "name", "welcome_message", "tone", "instructions", "actions", "suggested_questions", "allowed_origins", "greeting", "consent",
            "hours", "booking_url", "whatsapp_number", "show_powered_by", "updated_at")
    a = bot["appearance"]
    return {k: bot[k] for k in keys} | {"appearance": {"color": a["color"], "position": a["position"], "theme": a["theme"], "logo_url": logo_url(bot)}}


def widget_config(bot: dict, workspace: dict, away: str | None) -> dict:
    """Only what a visitor may see: never instructions, origins or internal IDs."""
    s = get_settings()
    v = bot_view(bot)
    base = s.app_url
    if v["appearance"]["logo_url"]:
        v["appearance"]["logo_url"] = base + v["appearance"]["logo_url"]
    can_hide = plan_of(workspace).id in ("growth", "unlimited")
    powered = {"text": s.BRAND_POWERED_BY_TEXT or f"Powered by {s.BRAND_NAME}", "url": s.BRAND_POWERED_BY_URL or base}
    return {k: v[k] for k in ("name", "welcome_message", "appearance", "suggested_questions", "greeting", "consent", "actions", "booking_url", "whatsapp_number")} | {
        "powered_by": powered if bot["show_powered_by"] or not can_hide else None,
        "away": {"active": bool(away), "message": away}, "handoff": bool(bot["actions"].get("handoff"))}
