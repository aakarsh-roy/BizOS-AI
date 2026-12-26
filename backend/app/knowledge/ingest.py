"""Build a source's passages. New passages replace old ones only after everything succeeded."""

import asyncio
from datetime import timedelta

from bson import ObjectId
from bson.binary import Binary, BinaryVectorDtype

from app.ai.embeddings import EmbeddingError, get_embedder
from app.core.logging import get_logger
from app.core.safe_http import BlockedAddress, FetchError
from app.db.tenant import TenantDB, now, parse_id
from app.jobs.queue import Permanent
from app.knowledge.chunk import make_passages
from app.knowledge.crawl import crawl
from app.knowledge.extract import Block, Extracted, UnreadableFile
from app.knowledge.isolate import read_file

log = get_logger("knowledge.ingest")
MAX_PASSAGES = 4000
EVERY = {"daily": timedelta(days=1), "weekly": timedelta(days=7)}


async def process_source(db: TenantDB, source_id: str, last_attempt: bool) -> None:
    src = await db.sources.find_one({"_id": parse_id(source_id)})
    if not src:  # deleted while waiting, or while an attempt that then crashed was storing passages
        await db.chunks.delete_many({"document_id": source_id})
        return
    had_content = bool(src.get("section_count"))
    await db.sources.update_one({"_id": src["_id"]}, {"$set": {"status": "processing", "error": None, "progress": None}})
    try:
        docs = await _read(db, src)
        passages, seen = [], set()
        for url, doc in docs:
            for p in await asyncio.to_thread(make_passages, doc):
                if p.text not in seen:  # footers and banners repeat on every page
                    seen.add(p.text)
                    passages.append((url, doc.title, p))
        if not passages:
            raise UnreadableFile("We found no readable text here.")
        if len(passages) > MAX_PASSAGES:
            raise UnreadableFile("This item has too much text. Split it into smaller files.")
        embedder = get_embedder()
        vectors = []
        for i in range(0, len(passages), 48):
            batch = passages[i:i + 48]
            vectors += await embedder.documents([p.for_search(title) for _, title, p in batch])
            if len(passages) > 48:
                await db.sources.update_one({"_id": src["_id"]}, {"$set": {"progress": {"done": len(vectors), "total": len(passages)}}})
        await _swap(db, src, docs, passages, vectors, embedder.name)
    except (UnreadableFile, FetchError, BlockedAddress) as exc:
        retry = isinstance(exc, FetchError) and not last_attempt
        await _failed(db, src, str(exc), had_content, retry)
        if retry:
            raise
        raise Permanent(str(exc)) from exc
    except EmbeddingError:
        await _failed(db, src, "Our search service did not answer. Please try again in a few minutes.", had_content, not last_attempt)
        raise
    except Exception:
        await _failed(db, src, "Something went wrong while reading this. Please try again.", had_content, not last_attempt)
        raise


async def _failed(db: TenantDB, src: dict, message: str, had_content: bool, retrying: bool) -> None:
    changes: dict = {"error": message, "progress": None}
    if retrying:
        changes["status"] = "queued"
    else:
        # A failed refresh keeps the earlier content usable, and says so.
        changes["status"] = "ready" if had_content else "failed"
        if had_content:
            changes["error"] = f"The last refresh failed, so the earlier version is still in use. {message}"
        if src.get("resync") in EVERY:
            changes["next_sync_at"] = now() + EVERY[src["resync"]]
    await db.sources.update_one({"_id": src["_id"]}, {"$set": changes})


async def _read(db: TenantDB, src: dict) -> list[tuple[str | None, Extracted]]:
    if src["type"] == "answer":
        return [(None, Extracted(src["question"], [Block(f"Question: {src['question']}\nAnswer: {src['answer']}")]))]
    if src["type"] == "file":
        if not src.get("file_id"):
            raise UnreadableFile("The original file is no longer stored. Upload it again.")
        meta, data = await db.read_file(src["file_id"])
        return [(None, await read_file(data, meta["filename"]))]

    async def progress(done: int, total: int) -> None:
        await db.sources.update_one({"_id": src["_id"]}, {"$set": {"progress": {"done": done, "total": total}}})

    return [(p.url, p.doc) for p in await crawl(src["url"], src.get("max_pages", 20), progress)]


async def _swap(db: TenantDB, src: dict, docs, passages, vectors, model: str) -> None:
    source_id, build = str(src["_id"]), ObjectId()
    if not await db.sources.find_one({"_id": src["_id"]}, {"_id": 1}):
        return
    rows = [{"document_id": source_id, "build": build, "content": p.text, "heading": p.heading, "source": title if src["type"] == "website" else src["title"],
             "url": url, "source_type": src["type"], "chunk_index": i, "embedding": Binary.from_vector(v, BinaryVectorDtype.FLOAT32),
             "embedding_model": model, "created_at": now()} for i, ((url, title, p), v) in enumerate(zip(passages, vectors, strict=True))]
    for i in range(0, len(rows), 500):
        await db.chunks.insert_many(rows[i:i + 500])
    await db.chunks.delete_many({"document_id": source_id, "build": {"$ne": build}})
    counts: dict[str | None, int] = {}
    for url, _, _ in passages:
        counts[url] = counts.get(url, 0) + 1
    changes = {"status": "ready", "error": None, "progress": None, "section_count": len(rows), "page_count": len(docs), "last_synced_at": now(),
               "pages": [{"url": u, "title": d.title, "section_count": counts.get(u, 0)} for u, d in docs] if src["type"] == "website" else [],
               "next_sync_at": now() + EVERY[src["resync"]] if src.get("resync") in EVERY else None}
    if not await db.sources.update_one({"_id": src["_id"]}, {"$set": changes}):
        await db.chunks.delete_many({"document_id": source_id})  # deleted while we were working
    await db.knowledge_changed()
    log.info("source ready", extra={"source_id": source_id, "passages": len(rows)})


async def delete_source(db: TenantDB, source_id: str) -> dict:
    src = await db.sources.get(source_id, "This knowledge item")
    await db.sources.delete_one({"_id": src["_id"]})
    await db.chunks.delete_many({"document_id": source_id})
    await db.delete_file(src.get("file_id"))
    await db.knowledge_changed()
    return src


def source_view(d: dict) -> dict:
    out = {"id": str(d["_id"]), "type": d["type"], "title": d["title"], "url": d.get("url"), "status": d["status"], "error": d.get("error"),
           "progress": d.get("progress"), "page_count": d.get("page_count", 0), "section_count": d.get("section_count", 0), "size_bytes": d.get("size_bytes"),
           "resync": d.get("resync", "off"), "last_synced_at": d.get("last_synced_at"), "created_at": d["created_at"]}
    if d["type"] == "answer":
        out |= {"question": d["question"], "answer": d["answer"]}
    return out
