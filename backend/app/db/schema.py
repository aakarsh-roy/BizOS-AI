"""Indexes and additive migrations, applied at startup. Each migration runs once."""

from pymongo import ASCENDING as A
from pymongo import DESCENDING as D
from pymongo import TEXT, UpdateOne
from pymongo.errors import DuplicateKeyError

from app.core.logging import get_logger
from app.db.client import get_database
from app.db.tenant import now

log = get_logger("db.schema")

INDEXES: dict[str, list[tuple[list, dict]]] = {
    "users": [([("email", A)], {"unique": True}), ([("company_id", A)], {})],
    "companies": [([("owner_id", A)], {}), ([("billing.subscription_id", A)], {"sparse": True})],
    "chatbots": [([("company_id", A)], {"unique": True}), ([("public_id", A)], {"unique": True})],
    "documents": [([("company_id", A), ("created_at", D)], {}), ([("type", A), ("next_sync_at", A)], {})],
    "document_chunks": [([("company_id", A), ("document_id", A)], {}),
                        ([("company_id", A), ("content", TEXT)], {"default_language": "none", "name": "keyword_search"})],
    "conversations": [([("company_id", A), ("updated_at", D)], {}), ([("company_id", A), ("status", A), ("updated_at", D)], {}),
                      ([("company_id", A), ("visitor_id", A)], {}), ([("company_id", A), ("created_at", D)], {})],
    "messages": [([("company_id", A), ("conversation_id", A), ("created_at", A)], {}),
                 ([("company_id", A), ("created_at", D)], {}),
                 ([("company_id", A), ("conversation_id", A), ("client_id", A)],
                  {"unique": True, "partialFilterExpression": {"client_id": {"$type": "string"}}})],
    "tickets": [([("company_id", A), ("created_at", D)], {}), ([("company_id", A), ("conversation_id", A)], {})],
    "leads": [([("company_id", A), ("created_at", D)], {}), ([("company_id", A), ("email", A)], {}),
              ([("company_id", A), ("conversation_id", A)], {})],
    "visitors": [([("company_id", A), ("visitor_id", A)], {"unique": True}), ([("company_id", A), ("email", A)], {})],
    "knowledge_gaps": [([("company_id", A), ("status", A), ("last_asked_at", D)], {})],
    "webhooks": [([("company_id", A)], {})],
    "webhook_deliveries": [([("company_id", A), ("webhook_id", A), ("created_at", D)], {}),
                           ([("created_at", A)], {"expireAfterSeconds": 30 * 86400})],
    "audit_log": [([("company_id", A), ("created_at", D)], {})],
    "usage": [([("company_id", A), ("period", A)], {"unique": True})],
    "counters": [([("company_id", A), ("key", A)], {"unique": True})],
    "invites": [([("token_hash", A)], {}), ([("mail_hash", A)], {}), ([("company_id", A)], {}), ([("expires_at", A)], {"expireAfterSeconds": 0})],
    "api_keys": [([("key_hash", A)], {}), ([("company_id", A)], {})],
    "file_index": [([("company_id", A)], {})],
    "sessions": [([("token_hash", A)], {}), ([("used_hashes", A)], {}), ([("user_id", A)], {}),
                 ([("expires_at", A)], {"expireAfterSeconds": 0})],
    "one_time_links": [([("token_hash", A)], {}), ([("expires_at", A)], {"expireAfterSeconds": 0})],
    "rate_limits": [([("expires_at", A)], {"expireAfterSeconds": 0})],
    "jobs": [([("status", A), ("run_at", A)], {}), ([("status", A), ("lease_until", A)], {}),
             ([("key", A)], {"unique": True, "partialFilterExpression": {"key": {"$type": "string"}}}),
             ([("finished_at", A)], {"expireAfterSeconds": 7 * 86400})],
    "billing_events": [([("created_at", A)], {"expireAfterSeconds": 90 * 86400})],
    "email_outbox": [([("to", A), ("created_at", D)], {}), ([("created_at", A)], {"expireAfterSeconds": 30 * 86400})],
}


async def _m001_single_schema(db) -> None:
    """Bring data written by earlier versions onto the current fields. Old fields are kept."""
    roles = {"user": "visitor", "assistant": "bot"}
    async for conv in db.conversations.find({"channel": {"$exists": False}}):
        is_widget = conv.get("agent_type") == "widget" or conv.get("is_widget")
        cid = str(conv["_id"])
        messages = await db.messages.find({"conversation_id": cid}).sort("created_at", 1).to_list()
        ops = [UpdateOne({"_id": m["_id"]}, {"$set": {"company_id": conv["company_id"], "text": m.get("content", ""),
                                                      "role": roles.get(m.get("role"), m.get("role")), "legacy": True}})
               for m in messages]
        if ops:
            await db.messages.bulk_write(ops)
        await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {
            "channel": "widget" if is_widget else "test", "status": "closed", "visitor_id": f"legacy-{cid}",
            "message_count": len(messages), "last_message": (messages[-1].get("content", "") if messages else "")[:200],
            "unread": False}})
    async for doc in db.documents.find({"type": {"$exists": False}}):
        website = doc.get("file_type") == "website"
        ready = doc.get("status") == "completed" and doc.get("chunk_count", 0) > 0
        await db.documents.update_one({"_id": doc["_id"]}, {"$set": {
            "type": "website" if website else "file",
            "title": doc.get("file_url") if website else doc.get("filename", "Document"),
            "url": doc.get("file_url") if website else None,
            "status": "ready" if ready else "failed", "section_count": doc.get("chunk_count", 0),
            "error": None if ready else "This item was not finished. Import it again.",
            "resync": "off", "created_at": doc.get("uploaded_at") or now()}})
    for name, key in (("tickets", "ticket"),):
        async for item in db[name].find({"number": {"$exists": False}}).sort("created_at", 1):
            counter = await db.counters.find_one_and_update({"company_id": item["company_id"], "key": key},
                                                            {"$inc": {"value": 1}}, upsert=True, return_document=True)
            await db[name].update_one({"_id": item["_id"]}, {"$set": {"number": 1000 + counter["value"]}})
    await db.leads.update_many({"status": {"$exists": False}}, {"$set": {"status": "new"}})


async def _m002_lowercase_emails(db) -> None:
    async for user in db.users.find({"email": {"$regex": "[A-Z]"}}):
        try:
            await db.users.update_one({"_id": user["_id"]}, {"$set": {"email": user["email"].lower()}})
        except DuplicateKeyError:
            log.warning("two accounts differ only by letter case", extra={"user_id": str(user["_id"])})


async def _m003_time_zone(db) -> None:
    """Workspaces of the first version had no time zone. New ones start with India's, so older ones get the same."""
    await db.companies.update_many({"timezone": {"$exists": False}}, {"$set": {"timezone": "Asia/Kolkata"}})


MIGRATIONS = {"001_single_schema": _m001_single_schema, "002_lowercase_emails": _m002_lowercase_emails, "003_time_zone": _m003_time_zone}


async def prepare_database() -> None:
    db = get_database()
    # Old single-field indexes with the same key but different options are left alone; names differ.
    for name, specs in INDEXES.items():
        for keys, options in specs:
            await db[name].create_index(keys, **options)
    for name, migrate in MIGRATIONS.items():
        if await db.migrations.find_one({"_id": name, "done": True}):
            continue
        await migrate(db)
        await db.migrations.update_one({"_id": name}, {"$set": {"done": True, "at": now()}}, upsert=True)
        log.info("migration applied", extra={"migration": name})
