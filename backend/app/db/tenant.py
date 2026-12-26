"""The only way request handlers and jobs reach business data.

`TenantDB(workspace_id)` returns collections that add the workspace filter to every read, write,
delete, aggregation and vector search. A query that names another workspace raises TenantViolation.
"""

import re
from datetime import UTC, datetime
from typing import Any

from bson import ObjectId
from pymongo import ReturnDocument

from app.core.errors import NotFound
from app.db.client import get_database

TENANT_FIELD = "company_id"
_FORBIDDEN_STAGES = {"$lookup", "$graphLookup", "$unionWith", "$out", "$merge", "$vectorSearch", "$search"}

COLLECTIONS = {
    "conversations": "conversations",
    "messages": "messages",
    "tickets": "tickets",
    "leads": "leads",
    "sources": "documents",
    "chunks": "document_chunks",
    "chatbots": "chatbots",
    "members": "users",
    "invites": "invites",
    "visitors": "visitors",
    "gaps": "knowledge_gaps",
    "webhooks": "webhooks",
    "deliveries": "webhook_deliveries",
    "audit": "audit_log",
    "usage": "usage",
    "counters": "counters",
    "files": "file_index",
    "api_keys": "api_keys",
    "jobs": "jobs",
}


class TenantViolation(RuntimeError):
    pass


def now() -> datetime:
    # MongoDB stores milliseconds; matching that keeps comparisons exact.
    t = datetime.now(UTC)
    return t.replace(microsecond=t.microsecond // 1000 * 1000)


def parse_id(value: str, what: str = "This item") -> ObjectId:
    if not isinstance(value, str) or not ObjectId.is_valid(value):
        raise NotFound(what)
    return ObjectId(value)


def text_search(q: str, fields: list[str]) -> dict:
    """Case-insensitive contains, with the visitor's text escaped."""
    pattern = {"$regex": re.escape(q.strip()[:100]), "$options": "i"}
    return {"$or": [{f: pattern} for f in fields]}


def _mentions_tenant(value: Any) -> bool:
    if isinstance(value, dict):
        return any(k == TENANT_FIELD or _mentions_tenant(v) for k, v in value.items())
    if isinstance(value, list):
        return any(_mentions_tenant(v) for v in value)
    return False


class TenantCollection:
    def __init__(self, collection, workspace_id: str):
        self._c = collection
        self._ws = workspace_id

    def _q(self, query: dict | None) -> dict:
        query = query or {}
        if _mentions_tenant(query):
            raise TenantViolation("Queries must not set the workspace themselves")
        return {TENANT_FIELD: self._ws, **query}

    @staticmethod
    def _u(update: dict) -> dict:
        if not update or not all(k.startswith("$") for k in update):
            raise TenantViolation("Updates must use operators")
        if _mentions_tenant(update):
            raise TenantViolation("Updates must not touch the workspace field")
        return update

    async def insert(self, doc: dict) -> ObjectId:
        if doc.get(TENANT_FIELD, self._ws) != self._ws:
            raise TenantViolation("Document belongs to another workspace")
        doc[TENANT_FIELD] = self._ws
        return (await self._c.insert_one(doc)).inserted_id

    async def insert_many(self, docs: list[dict]) -> None:
        for doc in docs:
            if doc.get(TENANT_FIELD, self._ws) != self._ws:
                raise TenantViolation("Document belongs to another workspace")
            doc[TENANT_FIELD] = self._ws
        if docs:
            await self._c.insert_many(docs)

    async def get(self, item_id: str, what: str = "This item") -> dict:
        doc = await self._c.find_one(self._q({"_id": parse_id(item_id, what)}))
        if not doc:
            raise NotFound(what)
        return doc

    async def find_one(self, query: dict | None = None, projection=None, sort=None) -> dict | None:
        return await self._c.find_one(self._q(query), projection, sort=sort)

    def find(self, query: dict | None = None, projection=None):
        return self._c.find(self._q(query), projection)

    async def count(self, query: dict | None = None) -> int:
        return await self._c.count_documents(self._q(query))

    async def update_one(self, query: dict, update: dict, upsert: bool = False) -> int:
        result = await self._c.update_one(self._q(query), self._u(update), upsert=upsert)
        return result.matched_count

    async def update_many(self, query: dict, update: dict) -> int:
        return (await self._c.update_many(self._q(query), self._u(update))).modified_count

    async def find_one_and_update(self, query: dict, update: dict, upsert: bool = False) -> dict | None:
        return await self._c.find_one_and_update(self._q(query), self._u(update), upsert=upsert,
                                                 return_document=ReturnDocument.AFTER)

    async def update_by_id(self, item_id: str, update: dict, what: str = "This item") -> dict:
        doc = await self.find_one_and_update({"_id": parse_id(item_id, what)}, update)
        if not doc:
            raise NotFound(what)
        return doc

    async def delete_one(self, query: dict) -> int:
        return (await self._c.delete_one(self._q(query))).deleted_count

    async def delete_many(self, query: dict) -> int:
        return (await self._c.delete_many(self._q(query))).deleted_count

    async def aggregate(self, pipeline: list[dict]) -> list[dict]:
        for stage in pipeline:
            if set(stage) & _FORBIDDEN_STAGES:
                raise TenantViolation(f"Stage not allowed: {next(iter(stage))}")
        cursor = await self._c.aggregate([{"$match": {TENANT_FIELD: self._ws}}, *pipeline])
        return await cursor.to_list()

    async def vector_search(self, index: str, vector: list[float], limit: int, filters: dict, project: dict) -> list[dict]:
        """Atlas Vector Search. The workspace filter is applied inside the index lookup."""
        if _mentions_tenant(filters):
            raise TenantViolation("Queries must not set the workspace themselves")
        cursor = await self._c.aggregate([
            {"$vectorSearch": {"index": index, "path": "embedding", "queryVector": vector,
                               "numCandidates": min(limit * 20, 1000), "limit": limit,
                               "filter": {TENANT_FIELD: {"$eq": self._ws}, **filters}}},
            {"$project": project | {"score": {"$meta": "vectorSearchScore"}}},
        ])
        return await cursor.to_list()


class TenantDB:
    conversations: TenantCollection
    messages: TenantCollection
    tickets: TenantCollection
    leads: TenantCollection
    sources: TenantCollection
    chunks: TenantCollection
    chatbots: TenantCollection
    members: TenantCollection
    invites: TenantCollection
    visitors: TenantCollection
    gaps: TenantCollection
    webhooks: TenantCollection
    deliveries: TenantCollection
    audit: TenantCollection
    usage: TenantCollection
    counters: TenantCollection
    files: TenantCollection
    api_keys: TenantCollection
    jobs: TenantCollection

    def __init__(self, workspace_id: str):
        if not isinstance(workspace_id, str) or not ObjectId.is_valid(workspace_id):
            raise TenantViolation("A valid workspace is required")
        self.workspace_id = workspace_id
        self._db = get_database()
        for attr, name in COLLECTIONS.items():
            setattr(self, attr, TenantCollection(self._db[name], workspace_id))

    async def workspace(self) -> dict:
        doc = await self._db.companies.find_one({"_id": ObjectId(self.workspace_id)})
        if not doc:
            raise NotFound("This workspace")
        return doc

    async def update_workspace(self, update: dict) -> dict:
        doc = await self._db.companies.find_one_and_update(
            {"_id": ObjectId(self.workspace_id)}, update, return_document=ReturnDocument.AFTER)
        if not doc:
            raise NotFound("This workspace")
        return doc

    async def knowledge_changed(self) -> None:
        await self.update_workspace({"$inc": {"kb_version": 1}})

    async def next_number(self, key: str, start: int = 1001) -> int:
        doc = await self.counters.find_one_and_update({"key": key}, {"$inc": {"value": 1}}, upsert=True)
        return start - 1 + (doc or {"value": 1})["value"]

    # ── Private files (GridFS). The workspace is checked against the tenant file index on every read.
    def _bucket(self):
        from gridfs.asynchronous import AsyncGridFSBucket
        return AsyncGridFSBucket(self._db)

    async def save_file(self, data: bytes, filename: str, content_type: str, kind: str) -> str:
        file_id = await self._bucket().upload_from_stream(filename, data, metadata={TENANT_FIELD: self.workspace_id})
        await self.files.insert({"_id": file_id, "filename": filename, "content_type": content_type, "kind": kind,
                                 "size": len(data), "created_at": now()})
        return str(file_id)

    async def read_file(self, file_id: str) -> tuple[dict, bytes]:
        meta = await self.files.get(file_id, "This file")
        stream = await self._bucket().open_download_stream(meta["_id"])
        return meta, await stream.read()

    async def delete_file(self, file_id: str | None) -> None:
        if not file_id:
            return
        from gridfs.errors import NoFile
        meta = await self.files.find_one({"_id": parse_id(file_id)})
        if meta:
            try:
                await self._bucket().delete(meta["_id"])
            except NoFile:
                pass
            await self.files.delete_one({"_id": meta["_id"]})

    async def destroy(self) -> None:
        """Delete the workspace and everything in it. People keep their sign-in but lose access."""
        async for meta in self.files.find({}):
            await self.delete_file(str(meta["_id"]))
        for attr in COLLECTIONS:
            if attr != "members":
                await getattr(self, attr).delete_many({})
        await self._db.users.update_many({TENANT_FIELD: self.workspace_id}, {"$set": {TENANT_FIELD: None, "role": None}})
        await self._db.companies.delete_one({"_id": ObjectId(self.workspace_id)})
