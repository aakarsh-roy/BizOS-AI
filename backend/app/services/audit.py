from app.db.tenant import TenantDB, now


async def record(db: TenantDB, actor: dict | None, action: str, summary: str) -> None:
    await db.audit.insert({"actor": (actor or {}).get("name", "System"), "actor_id": str((actor or {}).get("_id", "")),
                           "action": action, "summary": summary[:300], "created_at": now()})
