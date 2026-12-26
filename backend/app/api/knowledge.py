import re
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response, UploadFile
from pydantic import Field, field_validator

from app.api.auth import Body
from app.api.deps import Ctx, Page, member, paging
from app.api.workspace import clean_url
from app.core.errors import ApiError, Conflict
from app.core.ratelimit import limit
from app.core.safe_http import BlockedAddress, FetchError, check_url
from app.db import system
from app.db.tenant import now, text_search
from app.knowledge.extract import UnreadableFile, detect_type
from app.knowledge.ingest import EVERY, delete_source, source_view
from app.services import usage
from app.services.audit import record

router = APIRouter(prefix="/knowledge", tags=["knowledge"])
MAX_FILE = 10 * 1024 * 1024
Resync = Literal["off", "daily", "weekly"]


class Website(Body):
    url: str = Field(min_length=3, max_length=500)
    max_pages: int = Field(20, ge=1, le=20)
    resync: Resync = "off"
    _url = field_validator("url")(clean_url)


class Answer(Body):
    question: str = Field(min_length=3, max_length=300)
    answer: str = Field(min_length=1, max_length=4000)


class EditSource(Body):
    resync: Resync | None = None
    title: str | None = Field(None, min_length=1, max_length=200)


async def queue_source(ctx: Ctx, source_id: str) -> None:
    await system.enqueue_job("ingest", ctx.db.workspace_id, {"source_id": source_id}, key=f"ingest:{source_id}")


async def _add(ctx: Ctx, doc: dict, summary: str) -> dict:
    await usage.check_room(ctx.db, "sources")
    await limit("import", ctx.db.workspace_id, 60, 3600, "You have added many items in a short time. Please wait a little.")
    doc = {"status": "queued", "error": None, "progress": None, "section_count": 0, "page_count": 0, "resync": "off", "next_sync_at": None,
           "created_by": ctx.user_id, "created_at": now()} | doc
    doc["_id"] = await ctx.db.sources.insert(doc)
    await queue_source(ctx, str(doc["_id"]))
    await record(ctx.db, ctx.user, "knowledge.added", summary)
    return {"source": source_view(doc)}


@router.get("/sources")
async def list_sources(ctx: Ctx = Depends(member()), page: Page = Depends(paging), q: str = Query("", max_length=100),
                       type: Literal["file", "website", "answer"] | None = None, status: Literal["queued", "processing", "ready", "failed"] | None = None):
    query = ({"type": type} if type else {}) | ({"status": status} if status else {}) | (text_search(q, ["title", "url", "answer"]) if q.strip() else {})
    rows = await ctx.db.sources.find(query, {"pages": 0}).sort("created_at", -1).skip(page.skip).limit(page.page_size).to_list()
    return page.wrap([source_view(r) for r in rows], await ctx.db.sources.count(query))


@router.post("/files", status_code=201)
async def upload(file: UploadFile, ctx: Ctx = Depends(member("admin"))):
    data = await file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE:
        raise ApiError("This file is larger than 10 MB.", code="too_large", status=413)
    if not data:
        raise ApiError("This file is empty.", code="invalid_file")
    name = re.sub(r"[\x00-\x1f/\\<>:\"|?*]", "_", (file.filename or "document").strip())[-150:] or "document"
    try:
        kind = detect_type(data, name)
    except UnreadableFile as exc:
        raise ApiError(str(exc), code="invalid_file") from None
    types = {"pdf": "application/pdf", "txt": "text/plain", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
    await usage.check_room(ctx.db, "sources")
    file_id = await ctx.db.save_file(data, name, types[kind], "knowledge")
    try:
        return await _add(ctx, {"type": "file", "title": name, "file_id": file_id, "size_bytes": len(data)}, f"Uploaded {name}")
    except Exception:
        await ctx.db.delete_file(file_id)
        raise


@router.post("/websites", status_code=201)
async def add_website(body: Website, ctx: Ctx = Depends(member("admin"))):
    try:
        await check_url(body.url)
    except (BlockedAddress, FetchError) as exc:
        raise ApiError(str(exc), code="invalid_input", status=422, fields={"url": str(exc)}) from None
    if body.resync != "off":
        await usage.check_room(ctx.db, "resync")
    existing = await ctx.db.sources.find_one({"type": "website", "url": body.url})
    if existing:
        raise Conflict("This website is already in your knowledge. Use Refresh to read it again.", fields={"url": "Already added."})
    return await _add(ctx, {"type": "website", "title": body.url.split("://")[1].rstrip("/"), "url": body.url, "max_pages": body.max_pages, "resync": body.resync},
                      f"Added the website {body.url}")


@router.post("/answers", status_code=201)
async def add_answer(body: Answer, ctx: Ctx = Depends(member("admin"))):
    return await _add(ctx, {"type": "answer", "title": body.question, "question": body.question, "answer": body.answer}, f"Added an answer: {body.question}")


@router.put("/answers/{source_id}")
async def edit_answer(source_id: str, body: Answer, ctx: Ctx = Depends(member("admin"))):
    src = await ctx.db.sources.get(source_id, "This answer")
    if src["type"] != "answer":
        raise ApiError("Only written answers can be edited.")
    doc = await ctx.db.sources.update_by_id(source_id, {"$set": {"title": body.question, "question": body.question, "answer": body.answer, "status": "queued"}})
    await queue_source(ctx, source_id)
    await record(ctx.db, ctx.user, "knowledge.updated", f"Edited an answer: {body.question}")
    return {"source": source_view(doc)}


@router.get("/sources/{source_id}")
async def get_source(source_id: str, ctx: Ctx = Depends(member())):
    src = await ctx.db.sources.get(source_id, "This knowledge item")
    return {"source": source_view(src), "pages": src.get("pages") or []}


@router.patch("/sources/{source_id}")
async def edit_source(source_id: str, body: EditSource, ctx: Ctx = Depends(member("admin"))):
    src = await ctx.db.sources.get(source_id, "This knowledge item")
    changes: dict = {}
    if body.title:
        changes["title"] = body.title
    if body.resync:
        if src["type"] != "website":
            raise ApiError("Only websites can be refreshed on a schedule.")
        if body.resync != "off":
            await usage.check_room(ctx.db, "resync")
        changes |= {"resync": body.resync, "next_sync_at": now() + EVERY[body.resync] if body.resync in EVERY else None}
    if not changes:
        return {"source": source_view(src)}
    doc = await ctx.db.sources.update_by_id(source_id, {"$set": changes})
    if body.title and src["type"] != "website":
        await ctx.db.chunks.update_many({"document_id": source_id}, {"$set": {"source": body.title}})  # citations show the new name
        await ctx.db.knowledge_changed()
    await record(ctx.db, ctx.user, "knowledge.updated", f"Changed {doc['title']}")
    return {"source": source_view(doc)}


@router.post("/sources/{source_id}/resync")
async def resync(source_id: str, ctx: Ctx = Depends(member("admin"))):
    src = await ctx.db.sources.get(source_id, "This knowledge item")
    if src["status"] in ("queued", "processing"):
        return {"source": source_view(src)}
    await limit("import", ctx.db.workspace_id, 60, 3600, "You have added many items in a short time. Please wait a little.")
    doc = await ctx.db.sources.update_by_id(source_id, {"$set": {"status": "queued", "error": None}})
    await queue_source(ctx, source_id)
    return {"source": source_view(doc)}


@router.delete("/sources/{source_id}")
async def remove(source_id: str, ctx: Ctx = Depends(member("admin"))):
    src = await delete_source(ctx.db, source_id)
    await record(ctx.db, ctx.user, "knowledge.removed", f"Removed {src['title']}")
    return {"ok": True}


@router.get("/sources/{source_id}/file")
async def download(source_id: str, ctx: Ctx = Depends(member())):
    src = await ctx.db.sources.get(source_id, "This file")
    if not src.get("file_id"):
        raise ApiError("There is no file for this item.", code="not_found", status=404)
    meta, data = await ctx.db.read_file(src["file_id"])
    return Response(data, media_type="application/octet-stream", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(meta['filename'])}"})


# ── Unanswered questions ───────────────────────────────────────────────────
@router.get("/gaps")
async def gaps(ctx: Ctx = Depends(member()), page: Page = Depends(paging), status: Literal["open", "answered", "dismissed"] = "open"):
    rows = await ctx.db.gaps.find({"status": status}, {"embedding": 0}).sort([("count", -1), ("last_asked_at", -1)]).skip(page.skip).limit(page.page_size).to_list()
    return page.wrap([{"id": str(g["_id"]), "topic": g["topic"], "count": g["count"], "examples": list(dict.fromkeys(g["examples"])), "status": g["status"],
                       "last_asked_at": g["last_asked_at"]} for g in rows], await ctx.db.gaps.count({"status": status}))


@router.post("/gaps/{gap_id}/answer", status_code=201)
async def answer_gap(gap_id: str, body: Answer, ctx: Ctx = Depends(member("admin"))):
    await ctx.db.gaps.get(gap_id, "This question")
    out = await add_answer(body, ctx)
    await ctx.db.gaps.update_by_id(gap_id, {"$set": {"status": "answered", "source_id": out["source"]["id"]}})
    return out


@router.post("/gaps/{gap_id}/dismiss")
async def dismiss_gap(gap_id: str, ctx: Ctx = Depends(member("admin"))):
    await ctx.db.gaps.update_by_id(gap_id, {"$set": {"status": "dismissed"}}, "This question")
    return {"ok": True}
