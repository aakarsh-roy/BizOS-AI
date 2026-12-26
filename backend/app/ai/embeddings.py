"""Text to vectors. Hosted, local or (for tests only) hashed."""

import asyncio
import hashlib
import math
from typing import Protocol

import httpx
import numpy as np

from app.core.config import get_settings
from app.core.logging import get_logger
from app.knowledge.words import tokenize

log = get_logger("ai.embeddings")


class EmbeddingError(Exception):
    """The provider failed. Safe to retry."""


class Embedder(Protocol):
    name: str
    # Cosine similarity above which a passage is considered relevant for this model.
    threshold: float
    # Similarity above which two questions are treated as the same question.
    same_topic: float
    # Similarity at which a passage answers a question even if the words differ. Used by the built-in answers.
    strong: float

    async def documents(self, texts: list[str]) -> list[list[float]]: ...
    async def query(self, text: str) -> list[float]: ...


def _unit(vectors) -> list[list[float]]:
    arr = np.asarray(vectors, dtype=np.float32)
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    return (arr / np.where(norms == 0, 1, norms)).tolist()


class GeminiEmbedder:
    threshold, same_topic, strong = 0.60, 0.86, 0.72
    BATCH = 90

    def __init__(self):
        s = get_settings()
        self.model = s.GEMINI_EMBEDDING_MODEL.removeprefix("models/")
        self.name = f"gemini:{self.model}"
        self.client = httpx.AsyncClient(base_url="https://generativelanguage.googleapis.com/v1beta",
                                        headers={"x-goog-api-key": s.GEMINI_API_KEY}, timeout=30)

    async def _embed(self, texts: list[str], task: str) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), self.BATCH):
            body = {"requests": [{"model": f"models/{self.model}", "content": {"parts": [{"text": t[:8000]}]},
                                  "taskType": task} for t in texts[i:i + self.BATCH]]}
            for attempt in range(4):
                try:
                    r = await self.client.post(f"/models/{self.model}:batchEmbedContents", json=body)
                except httpx.HTTPError as exc:
                    if attempt == 3:
                        raise EmbeddingError("The search service is not reachable.") from exc
                else:
                    if r.status_code == 200:
                        out += [e["values"] for e in r.json()["embeddings"]]
                        break
                    if r.status_code not in (429, 500, 502, 503, 504) or attempt == 3:
                        log.error("embedding request failed", extra={"status": r.status_code, "body": r.text[:300]})
                        raise EmbeddingError("The search service returned an error.")
                await asyncio.sleep(2 ** attempt)
        return _unit(out)

    async def documents(self, texts: list[str]) -> list[list[float]]:
        return await self._embed(texts, "RETRIEVAL_DOCUMENT")

    async def query(self, text: str) -> list[float]:
        return (await self._embed([text], "RETRIEVAL_QUERY"))[0]


class LocalEmbedder:
    """A small multilingual search model (including Hindi) that runs on the server's CPU. No key, no per-use cost."""
    # This model scores everything high, so the floor only removes clearly unrelated passages.
    threshold, same_topic, strong = 0.79, 0.91, 0.855

    def __init__(self):
        from fastembed import TextEmbedding
        from fastembed.common.model_description import ModelSource, PoolingType
        s = get_settings()
        repo = s.LOCAL_EMBEDDING_MODEL
        self.name = f"local:{repo.split('/')[-1]}"
        if repo not in {m["model"] for m in TextEmbedding.list_supported_models()}:
            TextEmbedding.add_custom_model(model=repo, pooling=PoolingType.MEAN, normalization=True, sources=ModelSource(hf=repo), dim=384,
                                           model_file="onnx/model_quantized.onnx")
        self._model = TextEmbedding(repo, cache_dir=s.MODEL_CACHE_DIR or None)
        self._query, self._passage = ("query: ", "passage: ") if "e5" in repo else ("", "")
        self._lock = asyncio.Semaphore(2)

    async def documents(self, texts: list[str]) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), 16):  # small batches keep chat responsive while importing
            batch = [self._passage + t for t in texts[i:i + 16]]
            async with self._lock:
                out += await asyncio.to_thread(self._run, batch)
        return _unit(out) if out else []

    async def query(self, text: str) -> list[float]:
        async with self._lock:
            return _unit(await asyncio.to_thread(self._run, [self._query + text]))[0]

    def _run(self, texts: list[str]) -> list:
        return list(self._model.embed(texts))


class HashEmbedder:
    """Deterministic word hashing. Tests only: it matches words, not meaning."""
    name, threshold, same_topic, strong, DIM = "hash:v1", 0.32, 0.72, 2.0, 512

    def _one(self, text: str) -> list[float]:
        v = [0.0] * self.DIM
        for tok in tokenize(text):
            h = int.from_bytes(hashlib.blake2b(tok.encode(), digest_size=8).digest(), "big")
            v[h % self.DIM] += 1.0
        norm = math.sqrt(sum(x * x for x in v)) or 1.0
        return [x / norm for x in v]

    async def documents(self, texts: list[str]) -> list[list[float]]:
        return [self._one(t) for t in texts]

    async def query(self, text: str) -> list[float]:
        return self._one(text)


_embedder: Embedder | None = None


def get_embedder() -> Embedder:
    global _embedder
    if _embedder is None:
        s = get_settings()
        kind = s.EMBEDDING_PROVIDER
        if kind == "auto":
            kind = "gemini" if s.GEMINI_API_KEY else "local"
        _embedder = GeminiEmbedder() if kind == "gemini" else LocalEmbedder() if kind == "local" else HashEmbedder()
        log.info("embedding provider ready", extra={"provider": _embedder.name})
    return _embedder
