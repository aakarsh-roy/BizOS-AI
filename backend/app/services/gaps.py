"""Group questions the bot could not answer, so the owner can add the missing answer once."""

import numpy as np

from app.ai.embeddings import get_embedder
from app.db.tenant import TenantDB, now
from app.knowledge.words import keywords


async def record_gap(db: TenantDB, question: str, query: str) -> None:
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
