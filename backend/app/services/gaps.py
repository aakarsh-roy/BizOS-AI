"""Group questions the bot could not answer, so the owner can add the missing answer once."""

import re

import numpy as np

from app.ai.embeddings import get_embedder
from app.db.tenant import TenantDB, now, parse_id
from app.knowledge.words import keywords

_PRIVATE = re.compile(r"[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{0,190}\w|\+?\d[\d\s().-]{7,}\d")


async def forget_questions(db: TenantDB, texts: list[str]) -> None:
    """Remove one visitor's own words from the list of unanswered questions."""
    texts = [_PRIVATE.sub("…", t[:500]) for t in texts]
    async for gap in db.gaps.find({"$or": [{"examples": {"$in": texts}}, {"topic": {"$in": [t[:200] for t in texts]}}]}):
        left = [e for e in gap["examples"] if e not in texts]
        if left:
            await db.gaps.update_one({"_id": gap["_id"]}, {"$set": {"examples": left, "topic": gap["topic"] if gap["topic"] not in {t[:200] for t in texts} else left[0][:200]}})
        else:
            await db.gaps.delete_one({"_id": gap["_id"]})


async def record_gap(db: TenantDB, question: str, query: str, conversation_id: str | None = None) -> None:
    if conversation_id and not await db.conversations.find_one({"_id": parse_id(conversation_id)}, {"_id": 1}):
        return  # the visitor's data was deleted while this waited
    question, query = _PRIVATE.sub("…", question), _PRIVATE.sub("…", query)
    text = query or question
    if not keywords(text):
        return
    embedder = get_embedder()
    vector = await embedder.query(text)
    words = set(keywords(text))
    best, best_score = None, 0.0
    async for gap in db.gaps.find({"status": "open"}).sort("last_asked_at", -1).limit(300):
        same_model = gap.get("model") == embedder.name
        score = float(np.dot(vector, gap["embedding"])) if same_model else 0.0
        other = set(keywords(gap["topic"]))
        overlap = len(words & other) / max(len(words | other), 1)
        score = max(score, 1.0 if overlap >= 0.6 else 0)
        if score > best_score:
            best, best_score = gap, score
    if best and best_score >= embedder.same_topic:
        await db.gaps.update_one({"_id": best["_id"]}, {"$inc": {"count": 1}, "$set": {"last_asked_at": now()},
                                                        "$push": {"examples": {"$each": [question], "$slice": -5}}})
    else:
        await db.gaps.insert({"topic": question[:200], "count": 1, "examples": [question], "status": "open", "embedding": vector, "model": embedder.name,
                              "created_at": now(), "last_asked_at": now()})
