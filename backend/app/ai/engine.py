"""One visitor message in, a stream of events out. The same path serves the widget, the test chat and the API."""

import json
import re
import time
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field

from app.ai.basic import Hint
from app.ai.guard import Facts, SafeStream
from app.ai.prompts import rewrite_messages, system_prompt, user_prompt
from app.ai.provider import ModelError, TextDelta, TurnEnd, get_model
from app.ai.tools import ToolContext, definitions, run_tool
from app.core.logging import get_logger
from app.knowledge.retrieve import Hit, retrieve
from app.knowledge.words import detect_language, keywords, tokenize

log = get_logger("ai.engine")
MAX_ROUNDS = 4
WORKING = {"search_knowledge": "Looking a little further", "create_ticket": "Recording your request",
           "save_lead": "Saving your details", "request_human": "Asking the team"}
FALLBACK = {"other": "I don't have confirmed information on that, so I'd rather not guess.",
            "hi": "मेरे पास इसकी पक्की जानकारी नहीं है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।",
            "hinglish": "Mere paas iski pakki jaankari nahi hai, isliye main andaaza nahi lagaunga."}


@dataclass
class TurnResult:
    text: str = ""
    sources: list[dict] = field(default_factory=list)
    actions: list[dict] = field(default_factory=list)
    answered: bool | None = None  # None: small talk or an action, not a question about the business
    handoff: bool = False
    query: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    model: str = ""
    blocked: list[str] = field(default_factory=list)
    retrieved: list[Hit] = field(default_factory=list)


@dataclass
class Turn:
    ctx: ToolContext
    bot: dict
    business: str
    timezone: str
    history: list[dict]
    message: str
    away: str | None = None


async def _search_queries(turn: Turn, result: TurnResult) -> list[str]:
    """The visitor's words, plus a standalone version when the message leans on earlier ones or is not in English."""
    model, message = get_model(), turn.message
    needs_context = bool(turn.history) and len(message.split()) <= 25
    if model.mode != "live":
        words = keywords(message)
        earlier = [m["text"] for m in turn.history if m["role"] == "visitor"]
        if earlier and len(words) <= 2:
            return [message, f"{message} {' '.join(keywords(earlier[-1])[:5])}"]
        return [message]
    if not needs_context and detect_language(message) == "other":
        return [message]
    try:
        text, end = await model.complete(rewrite_messages(turn.history, message), 80)
    except ModelError:
        return [message]
    result.input_tokens += end.input_tokens
    result.output_tokens += end.output_tokens
    text = text.strip().strip('"').split("\n")[0][:300]
    if not text or text.upper().startswith("NONE"):
        return [message]
    return [message, text]


def _citation(n: int, h: Hit) -> dict:
    excerpt = h.text if len(h.text) <= 320 else h.text[:320].rsplit(" ", 1)[0] + "…"
    return {"n": n, "title": h.title, "url": h.url, "excerpt": excerpt, "type": h.type}


_UNSURE = re.compile(r"(don.?t|do not|cannot|can.?t|couldn.?t) (have|find|see|confirm|know)|no (information|details|mention)|not (sure|mentioned|listed)|unable to"
                     r"|jaankari nahi|nahi pata|जानकारी नहीं|पता नहीं", re.I)


def _attribute(text: str, question: str, hits: list[Hit]) -> list[int]:
    """If the model forgot its citation marks, link each sentence to the passage it shares most words and figures with."""
    have = [set(tokenize(f"{h.title} {h.heading} {h.text}")) for h in hits]
    asked, found = set(keywords(question)), []
    for sentence in re.split(r"(?<=[.!?।])\s+|\n+", text):
        words = set(keywords(sentence))
        if len(words) < 4:
            words |= asked  # "No, we are closed." only makes sense together with the question
        if len(words) < 3 or sentence.rstrip().endswith("?"):
            continue
        figures = {w for w in words if w.isdigit()} - asked
        # Sharing a figure that the visitor did not mention is strong evidence.
        scores = [(len(words & known) / len(words) + 0.15 * min(len(figures & known), 2) - i / 1000, i) for i, known in enumerate(have, 1)]
        best = max(scores, default=(0.0, 0))
        if best[0] >= 0.55 and best[1] not in found:
            found.append(best[1])
    return found[:3]


async def run_turn(turn: Turn) -> AsyncGenerator[dict]:
    """Yields status, delta, sources and action events, then {"type": "result", "result": TurnResult}."""
    started = time.perf_counter()
    ctx, model, result = turn.ctx, get_model(), TurnResult()
    lang = detect_language(turn.message)

    queries = await _search_queries(turn, result)
    result.query = queries[-1] if model.mode == "live" else turn.message
    ctx.hits = await retrieve(ctx.db, queries)
    result.retrieved = list(ctx.hits)

    system = system_prompt(turn.bot, turn.business, ctx.allowed, turn.away, turn.timezone)
    messages: list[dict] = [{"role": "system", "content": system}]
    for m in turn.history[-10:]:
        messages.append({"role": "user" if m["role"] == "visitor" else "assistant", "content": m["text"][:2000]})
    messages.append({"role": "user", "content": user_prompt(turn.message, ctx.hits)})

    facts = Facts(*(f"{h.title}\n{h.heading}\n{h.text}\n{h.url or ''}" for h in ctx.hits), turn.bot.get("instructions", ""),
                  system.split("\n")[1], turn.message, *(m["text"] for m in turn.history), turn.away or "", turn.business,
                  turn.bot.get("booking_url") or "", turn.bot.get("whatsapp_number") or "")
    safe = SafeStream(facts, len(ctx.hits))
    tools = definitions(ctx.allowed)

    for round_no in range(MAX_ROUNDS):
        last_round = round_no == MAX_ROUNDS - 1
        hint = Hint(turn.message, turn.history, ctx.hits, ctx.allowed, turn.business, " ".join(queries))
        end, spoken = TurnEnd(), ""
        async for event in model.stream(messages, [] if last_round else tools, hint=hint):
            if isinstance(event, TurnEnd):
                end = event
            elif isinstance(event, TextDelta):
                spoken += event.text
                text = safe.feed(event.text)
                if text:
                    yield {"type": "delta", "text": text}
        result.input_tokens += end.input_tokens
        result.output_tokens += end.output_tokens
        result.model = end.model
        if not end.tool_calls:
            break
        tail = safe.finish()
        if tail:
            yield {"type": "delta", "text": tail + " "}
        messages.append({"role": "assistant", "content": spoken or None, "tool_calls": [
            {"id": c.id, "type": "function", "function": {"name": c.name, "arguments": c.arguments or "{}"}} for c in end.tool_calls[:3]]})
        for call in end.tool_calls[:3]:
            before = len(ctx.actions)
            yield {"type": "status", "text": WORKING.get(call.name, "Working on it")}
            output = await run_tool(ctx, call.name, call.arguments)
            for action in ctx.actions[before:]:
                yield {"type": "action", "action": action["type"], "reference": action["reference"]}
            content = json.dumps(output, ensure_ascii=False)
            facts.add(content)
            safe.max_cite = len(ctx.hits)
            messages.append({"role": "tool", "tool_call_id": call.id, "name": call.name, "content": content})

    tail = safe.finish()
    if tail:
        yield {"type": "delta", "text": tail}

    result.blocked, result.actions, result.handoff = safe.blocked, ctx.actions, ctx.handoff_requested
    # "No, riders must be 16" is an answer. Small models sometimes mark such a "no" as missing information.
    # The other way round, "I don't have that information" without the mark still belongs in the owner's list.
    unsure = bool(_UNSURE.search(safe.output))
    declined = (unsure and not safe.cited) or (safe.declined and (unsure or not _attribute(safe.output, result.query, ctx.hits)))
    if safe.blocked:
        log.info("unsupported claim held back", extra={"claims": safe.blocked[:5]})
        if not safe.cited and not ctx.actions and not _attribute(safe.output, result.query, ctx.hits):
            declined = True  # nothing supported is left to say
        if len(safe.output.strip()) < 25 or declined:
            text = (" " if safe.output.strip() else "") + FALLBACK[lang]
            safe.output += text
            yield {"type": "delta", "text": text}
    elif not safe.output.strip():
        declined = True
        safe.output = FALLBACK[lang]
        yield {"type": "delta", "text": safe.output}

    result.text = safe.output.strip()
    cited = safe.cited or ([] if declined or ctx.actions else _attribute(result.text, result.query, ctx.hits))
    if declined and not safe.cited:
        cited = []
    result.sources = [_citation(n, ctx.hits[n - 1]) for n in sorted(cited)]
    if result.sources:
        yield {"type": "sources", "items": result.sources}
    if declined and not ctx.actions:
        result.answered = False
    elif cited:
        result.answered = True
    log.info("turn finished", extra={
        "mode": model.mode, "model": result.model, "passages": len(ctx.hits), "cited": len(cited), "answered": result.answered,
        "input_tokens": result.input_tokens, "output_tokens": result.output_tokens, "duration_ms": round((time.perf_counter() - started) * 1000)})
    yield {"type": "result", "result": result}
