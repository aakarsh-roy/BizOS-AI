"""Find the passages that answer a question: meaning search plus keyword search, fused, then filtered by relevance."""

import asyncio
import math
from collections import Counter, OrderedDict, defaultdict
from dataclasses import dataclass

import numpy as np

from app.ai.embeddings import EmbeddingError, get_embedder
from app.core.config import get_settings
from app.core.logging import get_logger
from app.db.tenant import TenantDB
from app.knowledge.words import keywords, tokenize

log = get_logger("knowledge.retrieve")
TOP_K = 6
RRF = 20  # how quickly a passage loses weight further down each list
KEYWORD_COVERAGE = 0.55  # share of the question's (rarity-weighted) words found in a passage
_FIELDS = {"content": 1, "heading": 1, "source": 1, "url": 1, "source_type": 1, "document_id": 1}


@dataclass
class Hit:
    id: str
    text: str
    heading: str
    title: str
    url: str | None
    type: str
    similarity: float
    coverage: float
    score: float


class _Index:
    """All passages of one workspace, held in memory and rebuilt when its knowledge changes."""

    def __init__(self, version: int, model: str, docs: list[dict]):
        self.version, self.model = version, model
        self.docs = [{k: d.get(k) for k in ("_id", "content", "heading", "source", "url", "source_type")} for d in docs]
        dims = Counter(len(_vector(d)) for d in docs if d.get("embedding_model") == model)
        dim = dims.most_common(1)[0][0] if dims else 0
        self.matrix = np.zeros((len(docs), dim), dtype=np.float32) if dim else None
        if self.matrix is not None:
            for i, d in enumerate(docs):
                v = _vector(d)
                if d.get("embedding_model") == model and len(v) == dim:
                    self.matrix[i] = v
        self.postings: dict[str, dict[int, int]] = {}
        self.lengths = np.zeros(len(docs), dtype=np.float32)
        for i, d in enumerate(docs):
            tokens = tokenize(f"{d.get('source', '')} {d.get('heading') or ''} {d['content']}")
            self.lengths[i] = len(tokens)
            for tok, n in Counter(tokens).items():
                self.postings.setdefault(tok, {})[i] = n
        self.avg = float(self.lengths.mean()) if len(docs) else 1.0

    @property
    def size(self) -> int:
        return len(self.docs)

    def idf(self, tok: str) -> float:
        n = len(self.postings.get(tok, ()))
        return math.log(1 + (len(self.docs) - n + 0.5) / (n + 0.5))

    def bm25(self, toks: list[str]) -> np.ndarray:
        scores = np.zeros(len(self.docs), dtype=np.float32)
        for tok in toks:
            idf = self.idf(tok)
            for i, tf in self.postings.get(tok, {}).items():
                scores[i] += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * self.lengths[i] / self.avg))
        return scores

    def coverage(self, toks: list[str], i: int) -> float:
        total = sum(self.idf(t) for t in toks)
        return sum(self.idf(t) for t in toks if i in self.postings.get(t, ())) / total if total else 0.0


def _vector(doc: dict) -> list[float]:
    v = doc.get("embedding")
    return v.as_vector().data if hasattr(v, "as_vector") else (v or [])


_cache: OrderedDict[str, _Index] = OrderedDict()
_locks: dict[str, asyncio.Lock] = {}
MAX_CACHED_PASSAGES = 200_000


async def _index(db: TenantDB) -> _Index:
    version, model = (await db.workspace()).get("kb_version", 0), get_embedder().name
    async with _locks.setdefault(db.workspace_id, asyncio.Lock()):
        cached = _cache.get(db.workspace_id)
        if cached and cached.version == version and cached.model == model:
            _cache.move_to_end(db.workspace_id)
            return cached
        docs = await db.chunks.find({}, _FIELDS | {"embedding": 1, "embedding_model": 1}).to_list()
        index = await asyncio.to_thread(_Index, version, model, docs)
        _cache[db.workspace_id] = index
        while len(_cache) > 1 and sum(i.size for i in _cache.values()) > MAX_CACHED_PASSAGES:
            old, _ = _cache.popitem(last=False)
            _locks.pop(old, None)
        return index


async def retrieve(db: TenantDB, queries: list[str], top_k: int = TOP_K) -> list[Hit]:
    """`queries` are phrasings of one question, for example the visitor's words and a rewritten version."""
    queries = [q for q in dict.fromkeys(q.strip() for q in queries) if q][:3]
    if not queries:
        return []
    try:
        vectors: list[list[float] | None] = list(await asyncio.gather(*(get_embedder().query(q) for q in queries)))
    except EmbeddingError:
        log.warning("embedding failed, using keyword search only")
        vectors = [None] * len(queries)
    if get_settings().VECTOR_SEARCH == "atlas":
        return await _atlas(db, queries, vectors, top_k)

    index = await _index(db)
    if not index.size:
        return []
    fused: dict[int, float] = defaultdict(float)
    best_sim: dict[int, float] = {}
    best_cov: dict[int, float] = {}
    for q, vector in zip(queries, vectors, strict=True):
        toks = keywords(q)
        sims = np.zeros(index.size, dtype=np.float32)
        if vector is not None and index.matrix is not None and len(vector) == index.matrix.shape[1]:
            sims = index.matrix @ np.asarray(vector, dtype=np.float32)
            for rank, i in enumerate(np.argsort(-sims)[:30]):
                fused[int(i)] += 1 / (RRF + rank)
        words = index.bm25(toks)
        for rank, i in enumerate(np.argsort(-words)[:30]):
            if words[i] > 0:
                fused[int(i)] += 1 / (RRF + rank)
        for i in fused:
            best_sim[i] = max(best_sim.get(i, 0.0), float(sims[i]))
            best_cov[i] = max(best_cov.get(i, 0.0), index.coverage(toks, i))
    hits = [_hit(index.docs[i], best_sim[i], best_cov[i], s) for i, s in fused.items()]
    return _select(hits, top_k)


async def _atlas(db: TenantDB, queries: list[str], vectors: list, top_k: int) -> list[Hit]:
    fused: dict[str, float] = defaultdict(float)
    sims: dict[str, float] = {}
    docs: dict[str, dict] = {}
    index_name = get_settings().ATLAS_VECTOR_INDEX
    for q, vector in zip(queries, vectors, strict=True):
        if vector is not None:
            for rank, d in enumerate(await db.chunks.vector_search(index_name, vector, 30, {}, _FIELDS)):
                key = str(d["_id"])
                docs[key] = d
                fused[key] += 1 / (RRF + rank)
                sims[key] = max(sims.get(key, 0.0), 2 * d["score"] - 1)  # Atlas reports (1 + cosine) / 2
        toks = keywords(q)
        if toks:
            rows = await db.chunks.find({"$text": {"$search": " ".join(set(toks) | set(q.lower().split()))}},
                                        _FIELDS | {"s": {"$meta": "textScore"}}).sort([("s", {"$meta": "textScore"})]).limit(30).to_list()
            for rank, d in enumerate(rows):
                key = str(d["_id"])
                docs.setdefault(key, d)
                fused[key] += 1 / (RRF + rank)
    hits = []
    for key, s in fused.items():
        have = set(tokenize(f"{docs[key].get('source', '')} {docs[key].get('heading') or ''} {docs[key]['content']}"))
        cov = max((sum(t in have for t in ks) / len(ks) for ks in map(keywords, queries) if ks), default=0.0)
        hits.append(_hit(docs[key], sims.get(key, 0.0), cov, s))
    return _select(hits, top_k)


def _hit(d: dict, sim: float, cov: float, score: float) -> Hit:
    from app.ai.guard import without_orders
    return Hit(str(d["_id"]), without_orders(d["content"]), d.get("heading") or "", d.get("source") or "Document", d.get("url"),
               d.get("source_type") or ("website" if str(d.get("source", "")).startswith("http") else "file"),
               round(sim, 4), round(cov, 4), score)


def _select(hits: list[Hit], top_k: int) -> list[Hit]:
    threshold = get_embedder().threshold
    relevant = [h for h in hits if h.text and (h.similarity >= threshold or h.coverage >= KEYWORD_COVERAGE)]
    # A curated answer written by the owner wins a close race.
    relevant.sort(key=lambda h: -(h.score + (0.001 if h.type == "answer" else 0) + 0.1 * h.similarity + 0.02 * h.coverage))
    return relevant[:top_k]
