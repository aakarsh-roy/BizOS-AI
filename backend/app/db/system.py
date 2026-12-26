"""Lookups that must happen before a workspace is known: sign-in, public bot IDs, queues.

Every function here is narrow on purpose. Business data is never returned from this module.
"""

from datetime import datetime, timedelta

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.db.client import get_database
from app.db.tenant import now


# ── Users and sessions ──────────────────────────────────────────────────────
async def user_by_email(email: str) -> dict | None:
    return await get_database().users.find_one({"email": email.strip().lower()})


async def user_by_id(user_id: str) -> dict | None:
    return await get_database().users.find_one({"_id": ObjectId(user_id)}) if ObjectId.is_valid(user_id) else None


async def create_user(doc: dict) -> dict:
    doc["_id"] = (await get_database().users.insert_one(doc)).inserted_id
    return doc


async def update_user(user_id, changes: dict) -> dict | None:
    return await get_database().users.find_one_and_update(
        {"_id": ObjectId(user_id)}, {"$set": changes | {"updated_at": now()}}, return_document=ReturnDocument.AFTER)


async def claim_workspace_slot(user_id, workspace_id: str) -> bool:
    """Attach a workspace to a user only if they have none, so double clicks cannot create two."""
    result = await get_database().users.update_one(
        {"_id": ObjectId(user_id), "company_id": None},
        {"$set": {"company_id": workspace_id, "role": "owner", "joined_at": now(), "updated_at": now()}})
    return result.modified_count == 1


async def create_session(doc: dict) -> str:
    return str((await get_database().sessions.insert_one(doc)).inserted_id)


async def get_session(session_id: str) -> dict | None:
    return await get_database().sessions.find_one({"_id": ObjectId(session_id)}) if ObjectId.is_valid(session_id) else None


async def rotate_session(old_hash: str, new_hash: str, expires_at: datetime) -> dict | None:
    return await get_database().sessions.find_one_and_update(
        {"token_hash": old_hash, "revoked": False, "expires_at": {"$gt": now()}},
        {"$set": {"token_hash": new_hash, "previous_hash": old_hash, "rotated_at": now(), "expires_at": expires_at},
         "$push": {"used_hashes": {"$each": [old_hash], "$slice": -50}}},
        return_document=ReturnDocument.AFTER)


async def session_by_used_hash(token_hash: str) -> dict | None:
    return await get_database().sessions.find_one({"used_hashes": token_hash})


async def revoke_sessions(query: dict) -> None:
    await get_database().sessions.update_many(query, {"$set": {"revoked": True}})


# ── One-time links (verify, reset, invite) ──────────────────────────────────
async def save_link(kind: str, token_hash: str, data: dict, ttl: timedelta) -> None:
    db = get_database()
    if "user_id" in data:
        await db.one_time_links.delete_many({"kind": kind, "data.user_id": data["user_id"]})
    await db.one_time_links.insert_one({"kind": kind, "token_hash": token_hash, "data": data,
                                        "created_at": now(), "expires_at": now() + ttl})


async def use_link(kind: str, token_hash: str) -> dict | None:
    doc = await get_database().one_time_links.find_one_and_delete(
        {"kind": kind, "token_hash": token_hash, "expires_at": {"$gt": now()}})
    return doc["data"] if doc else None


async def invite_by_hash(token_hash: str) -> dict | None:
    return await get_database().invites.find_one({"token_hash": token_hash, "expires_at": {"$gt": now()}})


# ── Workspaces ──────────────────────────────────────────────────────────────
async def create_workspace(doc: dict) -> str:
    return str((await get_database().companies.insert_one(doc)).inserted_id)


async def delete_empty_workspace(workspace_id: str) -> None:
    await get_database().companies.delete_one({"_id": ObjectId(workspace_id)})
    await get_database().chatbots.delete_many({"company_id": workspace_id})


async def workspace_id_for_bot(public_id: str) -> str | None:
    bot = await get_database().chatbots.find_one({"public_id": public_id}, {"company_id": 1})
    return bot["company_id"] if bot else None


async def workspace_id_for_logo(file_id: str) -> str | None:
    if not ObjectId.is_valid(file_id):
        return None
    meta = await get_database().file_index.find_one({"_id": ObjectId(file_id), "kind": "logo"}, {"company_id": 1})
    return meta["company_id"] if meta else None


async def workspace_id_for_api_key(key_hash: str) -> str | None:
    doc = await get_database().api_keys.find_one_and_update({"key_hash": key_hash}, {"$set": {"last_used_at": now()}})
    return doc["company_id"] if doc else None


async def workspace_id_for_subscription(subscription_id: str) -> str | None:
    doc = await get_database().companies.find_one({"billing.subscription_id": subscription_id}, {"_id": 1})
    return str(doc["_id"]) if doc else None


async def first_billing_event(event_id: str) -> bool:
    """True once per provider event, so repeated deliveries change nothing."""
    try:
        await get_database().billing_events.insert_one({"_id": event_id, "created_at": now()})
        return True
    except DuplicateKeyError:
        return False


async def demo_workspace_id() -> str | None:
    company = await get_database().companies.find_one({"is_demo": True}, {"_id": 1})
    return str(company["_id"]) if company else None


async def demo_bot_id() -> str | None:
    workspace_id = await demo_workspace_id()
    bot = await get_database().chatbots.find_one({"company_id": workspace_id}, {"public_id": 1}) if workspace_id else None
    return bot["public_id"] if bot else None


async def all_workspaces(page: int, page_size: int, q: str = "") -> tuple[list[dict], int]:
    from app.db.tenant import text_search
    db, query = get_database(), text_search(q, ["name", "website"]) if q else {}
    rows = await db.companies.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list()
    return rows, await db.companies.count_documents(query)


# ── Rate limits: one atomic counter per key and time window, shared by all instances ─────────
async def hit_counter(key: str, window_seconds: int) -> tuple[int, int]:
    t = now()
    bucket = int(t.timestamp()) // window_seconds
    ends = (bucket + 1) * window_seconds
    for _ in range(3):
        try:
            doc = await get_database().rate_limits.find_one_and_update(
                {"_id": f"{key}:{bucket}"},
                {"$inc": {"n": 1}, "$setOnInsert": {"expires_at": t + timedelta(seconds=window_seconds * 2)}},
                upsert=True, return_document=ReturnDocument.AFTER)
            return (doc or {"n": 1})["n"], max(1, ends - int(t.timestamp()))
        except DuplicateKeyError:
            continue
    return 1, window_seconds


async def read_counter(key: str, window_seconds: int) -> tuple[int, int]:
    t = int(now().timestamp())
    bucket = t // window_seconds
    doc = await get_database().rate_limits.find_one({"_id": f"{key}:{bucket}"})
    return (doc["n"] if doc else 0), (bucket + 1) * window_seconds - t


async def clear_counter(key: str, window_seconds: int) -> None:
    bucket = int(now().timestamp()) // window_seconds
    await get_database().rate_limits.delete_one({"_id": f"{key}:{bucket}"})


# ── Job queue ───────────────────────────────────────────────────────────────
async def enqueue_job(kind: str, workspace_id: str | None, payload: dict, delay: float = 0, key: str | None = None) -> str | None:
    doc = {"kind": kind, "company_id": workspace_id, "payload": payload, "status": "queued", "attempts": 0,
           "run_at": now() + timedelta(seconds=delay), "lease_until": None, "error": None, "created_at": now()}
    if key:
        doc["key"] = key
    try:
        return str((await get_database().jobs.insert_one(doc)).inserted_id)
    except DuplicateKeyError:
        return None


async def claim_job(lease_seconds: int) -> dict | None:
    t = now()
    return await get_database().jobs.find_one_and_update(
        {"$or": [{"status": "queued", "run_at": {"$lte": t}}, {"status": "running", "lease_until": {"$lte": t}}]},
        {"$set": {"status": "running", "lease_until": t + timedelta(seconds=lease_seconds)}, "$inc": {"attempts": 1}},
        sort=[("run_at", 1)], return_document=ReturnDocument.AFTER)


async def extend_job(job_id, lease_seconds: int) -> None:
    await get_database().jobs.update_one({"_id": job_id, "status": "running"},
                                         {"$set": {"lease_until": now() + timedelta(seconds=lease_seconds)}})


async def finish_job(job_id, changes: dict, drop_key: bool = True) -> None:
    update: dict = {"$set": changes}
    if drop_key:
        update["$unset"] = {"key": ""}
    await get_database().jobs.update_one({"_id": job_id}, update)


async def take_turn(name: str, every_seconds: int) -> bool:
    """True for exactly one instance per period. Used by the scheduler."""
    t = now()
    try:
        doc = await get_database().locks.find_one_and_update(
            {"_id": name, "next_at": {"$lte": t}}, {"$set": {"next_at": t + timedelta(seconds=every_seconds)}}, upsert=True)
    except DuplicateKeyError:
        return False
    return doc is None or doc["next_at"] <= t


async def due_resyncs(limit: int = 50) -> list[dict]:
    return await get_database().documents.find(
        {"type": "website", "next_sync_at": {"$lte": now()}, "status": {"$in": ["ready", "failed"]}},
        {"_id": 1, "company_id": 1}).limit(limit).to_list()


async def all_source_ids() -> list[tuple[str, str]]:
    return [(str(d["_id"]), d["company_id"]) async for d in get_database().documents.find({"status": {"$ne": "failed"}}, {"company_id": 1})]


async def workspaces_with_retention() -> list[dict]:
    return await get_database().companies.find({"retention_days": {"$gt": 0}}, {"_id": 1, "retention_days": 1}).to_list()


# ── Outbox: every email, for local installs without SMTP and for support ─────────────────────
async def record_email(doc: dict) -> None:
    await get_database().email_outbox.insert_one(doc | {"created_at": now()})


async def recent_emails(to: str | None, limit: int = 20) -> list[dict]:
    return await get_database().email_outbox.find({"to": to} if to else {}).sort("created_at", -1).limit(limit).to_list()
