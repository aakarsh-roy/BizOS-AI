"""The only module that talks to a chat model. Everything is driven by environment variables."""

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger

log = get_logger("ai.provider")


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str


@dataclass
class TextDelta:
    text: str


@dataclass
class TurnEnd:
    tool_calls: list[ToolCall] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    model: str = ""


class ModelError(Exception):
    """No model could answer."""


class ChatModel(Protocol):
    mode: str

    def stream(self, messages: list[dict], tools: list[dict], *, hint: Any = None, max_tokens: int | None = None, model: str | None = None) -> AsyncIterator[TextDelta | TurnEnd]: ...
    async def complete(self, messages: list[dict], max_tokens: int) -> tuple[str, TurnEnd]: ...


class _Retryable(Exception):
    def __init__(self, message: str, wait: float = 0):
        super().__init__(message)
        self.wait = wait


class LiveModel:
    mode = "live"

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None):
        s = get_settings()
        self.s = s
        self.client = httpx.AsyncClient(
            base_url=s.LLM_BASE_URL.rstrip("/"), headers={"Authorization": f"Bearer {s.LLM_API_KEY}"}, transport=transport,
            timeout=httpx.Timeout(s.LLM_TIMEOUT_SECONDS, connect=8), limits=httpx.Limits(max_connections=200))

    def _body(self, model: str, messages: list[dict], tools: list[dict], max_tokens: int) -> dict:
        body = {"model": model, "messages": messages, "stream": True, "stream_options": {"include_usage": True},
                "temperature": self.s.LLM_TEMPERATURE, "max_tokens": max_tokens}
        effort = self.s.LLM_REASONING_EFFORT or ("low" if "gpt-oss" in model else "")
        if effort:
            body["reasoning_effort"] = effort
            body["max_tokens"] = max_tokens + 600  # hidden reasoning counts as output
        if tools:
            body["tools"] = [{"type": "function", "function": t} for t in tools]
            body["tool_choice"] = "auto"
        return body

    async def stream(self, messages, tools, *, hint=None, max_tokens: int | None = None, model: str | None = None):
        first = model or self.s.LLM_MODEL
        plan = [(first, tools), (first, tools)]
        if self.s.LLM_FALLBACK_MODEL and first != self.s.LLM_FALLBACK_MODEL:
            plan.append((self.s.LLM_FALLBACK_MODEL, tools))
        last = "unknown"
        for attempt, (name, use_tools) in enumerate(plan):
            started = False
            try:
                async for event in self._once(name, messages, use_tools, max_tokens or self.s.LLM_MAX_OUTPUT_TOKENS):
                    started = started or isinstance(event, TextDelta)
                    yield event
                return
            except (_Retryable, httpx.HTTPError) as exc:
                last = f"{type(exc).__name__}: {exc}"
                log.warning("model call failed", extra={"model": name, "attempt": attempt + 1, "reason": last[:300]})
                if started:  # the visitor already saw part of the answer
                    raise ModelError("The answer was interrupted.") from exc
                if attempt < len(plan) - 1:
                    await asyncio.sleep(min(getattr(exc, "wait", 0) or 0.4 * (attempt + 1), 3))
        raise ModelError(last)

    async def _once(self, model: str, messages: list[dict], tools: list[dict], max_tokens: int):
        calls: dict[int, ToolCall] = {}
        end = TurnEnd(model=model)
        async with self.client.stream("POST", "/chat/completions", json=self._body(model, messages, tools, max_tokens)) as r:
            if r.status_code != 200:
                text = (await r.aread()).decode("utf-8", "replace")[:500]
                if r.status_code in (400, 404, 408, 409, 413, 422, 429) or r.status_code >= 500:
                    try:
                        wait = float(r.headers.get("retry-after", 0))
                    except ValueError:
                        wait = 0
                    raise _Retryable(f"{r.status_code} {text}", wait)
                raise ModelError(f"{r.status_code} {text}")
            async for line in r.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                chunk = json.loads(data)
                if chunk.get("error"):
                    raise _Retryable(str(chunk["error"])[:300])
                usage = chunk.get("usage") or (chunk.get("x_groq") or {}).get("usage")
                if usage:
                    end.input_tokens, end.output_tokens = usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)
                for choice in chunk.get("choices") or []:
                    delta = choice.get("delta") or {}
                    if delta.get("content"):
                        yield TextDelta(delta["content"])
                    for tc in delta.get("tool_calls") or []:
                        fn, i = tc.get("function") or {}, tc.get("index", 0)
                        call = calls.setdefault(i, ToolCall(tc.get("id") or f"call_{i}", "", ""))
                        call.name += fn.get("name") or ""
                        call.arguments += fn.get("arguments") or ""
        end.tool_calls = [calls[i] for i in sorted(calls)]
        yield end

    async def complete(self, messages: list[dict], max_tokens: int = 120) -> tuple[str, TurnEnd]:
        text, end = "", TurnEnd()
        async for event in self.stream(messages, [], max_tokens=max_tokens, model=self.s.LLM_FAST_MODEL or None):
            if isinstance(event, TextDelta):
                text += event.text
            else:
                end = event
        return text.strip(), end


_model: ChatModel | None = None


def get_model() -> ChatModel:
    global _model
    if _model is None:
        if get_settings().llm_mode == "live":
            _model = LiveModel()
        else:
            from app.ai.basic import BasicModel
            _model = BasicModel()
        log.info("answer engine ready", extra={"mode": _model.mode})
    return _model


def set_model(model: ChatModel | None) -> None:
    """Used by tests and evals."""
    global _model
    _model = model


def cost_usd(input_tokens: int, output_tokens: int) -> float:
    s = get_settings()
    return round((input_tokens * s.LLM_INPUT_COST_PER_MILLION + output_tokens * s.LLM_OUTPUT_COST_PER_MILLION) / 1e6, 6)
