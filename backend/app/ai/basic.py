"""Built-in answers for installs without a model key.

It quotes the best matching sentences from the business's own content and follows simple rules for tickets,
leads and handoff. It never writes new facts. The dashboard says clearly when it is in use.
"""

import json
import re
from dataclasses import dataclass, field

from app.ai.embeddings import get_embedder
from app.ai.guard import NO_ANSWER
from app.ai.provider import TextDelta, ToolCall, TurnEnd
from app.knowledge.retrieve import Hit
from app.knowledge.words import detect_language, keywords, tokenize


@dataclass
class Hint:
    message: str
    history: list[dict] = field(default_factory=list)
    hits: list[Hit] = field(default_factory=list)
    tools: list[str] = field(default_factory=list)
    business: str = ""
    search_text: str = ""


SAY = {
    "hello": ("Hello! How can I help you today?", "नमस्ते! मैं आपकी क्या मदद कर सकता हूँ?", "Namaste! Main aapki kya madad kar sakta hoon?"),
    "thanks": ("You're welcome! Is there anything else I can help with?", "आपका स्वागत है! और कुछ मदद चाहिए?", "Aapka swagat hai! Aur kuch madad chahiye?"),
    "none": ("I don't have that information, so I'd rather not guess.", "मेरे पास यह जानकारी नहीं है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।",
             "Mere paas yeh jaankari nahi hai, isliye main andaaza nahi lagaunga."),
    "offer": (" Would you like me to pass your question to the team?", " क्या मैं आपका सवाल टीम तक पहुँचा दूँ?", " Kya main aapka sawaal team tak pahuncha doon?"),
    "ask_ticket": ("I can record this for the team. Please describe the problem, and add your email so they can reply.",
                   "मैं इसे टीम के लिए दर्ज कर सकता हूँ। कृपया समस्या बताएँ और अपना ईमेल भी लिखें।",
                   "Main ise team ke liye record kar sakta hoon. Kripya problem batayein aur apna email bhi likhein."),
    "ticket": ("Done. Your request is recorded with the reference {ref}. The team will follow up.",
               "हो गया। आपका अनुरोध {ref} नंबर से दर्ज है। टीम आपसे संपर्क करेगी।", "Ho gaya. Aapki request {ref} number se record ho gayi hai. Team aapse sampark karegi."),
    "ask_lead": ("Happy to help with that. Please share your name and email, and the team will contact you.",
                 "ज़रूर। कृपया अपना नाम और ईमेल लिखें, टीम आपसे संपर्क करेगी।", "Zaroor. Kripya apna naam aur email likhein, team aapse sampark karegi."),
    "lead": ("Thank you, {name}. Your details are saved and the team will contact you.", "धन्यवाद {name}। आपकी जानकारी सेव हो गई है, टीम आपसे संपर्क करेगी।",
             "Dhanyavaad {name}. Aapki details save ho gayi hain, team aapse sampark karegi."),
    "human": ("I've asked the team to join this chat. A person will reply here.", "मैंने टीम को बुला लिया है। कोई व्यक्ति यहीं जवाब देगा।",
              "Maine team ko bula liya hai. Koi person yahin reply karega."),
    "failed": ("I could not do that just now. Please try again in a moment.", "यह अभी नहीं हो पाया। कृपया थोड़ी देर में फिर कोशिश करें।",
               "Yeh abhi nahi ho paya. Kripya thodi der mein phir koshish karein."),
}
_LANG = {"other": 0, "hi": 1, "hinglish": 2}
EMAIL = re.compile(r"[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{0,190}\w")
PHONE = re.compile(r"\+?\d[\d\s-]{7,}\d")
_HELLO = re.compile(r"^\W*(hi+|hello|hey|namaste|namaskar|good (morning|afternoon|evening)|नमस्ते|नमस्कार)\b.{0,25}$", re.I)
_THANKS = re.compile(r"^\W*(thanks?|thank you|ok(ay)?|great|dhanyavaad|shukriya|theek hai|धन्यवाद|शुक्रिया)\b.{0,25}$", re.I)
_HUMAN = re.compile(r"\b(human|real person|a person|someone|agent|representative|manager|insaan)\b.*|\bkisi se baat|इंसान|किसी से बात", re.I)
_HUMAN_VERB = re.compile(r"\b(talk|speak|chat|connect|transfer|call|get|want|need|baat)\b|बात|^\W*(human|agent)\W*$", re.I)
_TICKET = re.compile(r"\b(ticket|complain(t)?|report (a|an|this)|raise (a|an)|not working|broken|damaged|defective|faulty|wrong item|missing item|shikayat|kharab)\b|शिकायत|खराब|टूट", re.I)
_LEAD = re.compile(r"\b(quote|quotation|call me|contact me|get in touch|interested in|i want to (buy|order|book)|bulk order|corporate order|demo|callback|kharidna)\b|खरीदना", re.I)
_QUESTION = re.compile(r"\?|^\W*(what|when|where|how|do|does|can|is|are|which|who|will|kya|kab|kaise|kitn|kahan)\b|क्या|कब|कैसे|कितन|कहाँ", re.I)
_YES = re.compile(r"^\W*(yes|yes please|yeah|sure|please do|ok|okay|haan|ji|हाँ|हां|जी)\b.{0,15}$", re.I)
_NAME = re.compile(r"(?:my name is|i am|i'm|this is|name[:\s]+|mera naam|मेरा नाम)\s+([^\W\d_][\w.'-]*(?:\s[^\W\d_][\w.'-]*)?)", re.I)


_ROW = re.compile(r"^[^:;]{1,40}: [^;]+; [^:;]{1,60}: ")
# Words that describe the question rather than its subject.
_GENERIC = set(tokenize("""long take much many cost price rate sell buy shop store offer available good best kind type possible work use find help hour open time day
question number information detail info really currently today tomorrow show please also still exactly usually normally sir madam other need tall recommend suggest place come visit accept
bought happen elsewhere month week year old month instalment soon wait using lagega lagta milta milega bechte daughter son fit frame arrive"""))


_PRICE = tokenize("price")[0]


def _say(key: str, lang: str, **kw) -> str:
    return SAY[key][_LANG[lang]].format(**kw)


def _last_bot(history: list[dict]) -> str:
    return next((m["text"] for m in reversed(history) if m["role"] == "bot"), "")


def _asked(history: list[dict], key: str) -> bool:
    return any(s.strip()[:30] in _last_bot(history) for s in SAY[key])


class BasicModel:
    mode = "basic"

    async def complete(self, messages: list[dict], max_tokens: int = 120) -> tuple[str, TurnEnd]:
        return "", TurnEnd(model="built-in")

    async def stream(self, messages: list[dict], tools: list[dict], *, hint: Hint | None = None, **_):
        hint = hint or Hint("")
        lang = detect_language(hint.message)
        results = [(m["name"], json.loads(m["content"])) for m in messages if m["role"] == "tool"]
        if results:
            text = self._after_tool(*results[-1], hint, lang)
        else:
            call = self._action(hint)
            if isinstance(call, ToolCall):
                yield TurnEnd([call], model="built-in")
                return
            text = _say(call, lang) if call else self._answer(hint, lang)
        for piece in re.findall(r"\S+\s*|\s+", text):
            yield TextDelta(piece)
        yield TurnEnd(model="built-in")

    def _after_tool(self, name: str, result: dict, hint: Hint, lang: str) -> str:
        if not result.get("ok"):
            return _say("ask_lead" if name == "save_lead" else "failed", lang)
        if name == "create_ticket":
            return _say("ticket", lang, ref=result["reference"])
        if name == "save_lead":
            return _say("lead", lang, name=self._name(hint.message) or "").replace(" ,", ",").replace("  ", " ")
        return _say("human", lang)

    def _action(self, hint: Hint) -> ToolCall | str | None:
        msg, history = hint.message, hint.history
        visitor = " ".join(m["text"] for m in history if m["role"] == "visitor") + " " + msg
        email = EMAIL.search(msg) or EMAIL.search(visitor)
        question = bool(_QUESTION.search(msg))
        if "request_human" in hint.tools and _HUMAN.search(msg) and _HUMAN_VERB.search(msg):
            return self._call("request_human", reason=msg[:300])
        if _HELLO.match(msg):
            return "hello"
        if "create_ticket" in hint.tools:
            if _asked(history, "ask_ticket") and len(msg.split()) >= 3:
                body = EMAIL.sub("", msg).strip(" ,.")
                first = next((m["text"] for m in reversed(history) if m["role"] == "visitor"), "")
                return self._call("create_ticket", title=(body or first)[:80], description=f"{first}\n{msg}"[:2000], email=email and email[0])
            if _TICKET.search(msg) and not (question and hint.hits):
                if len(msg.split()) >= 8 and EMAIL.search(msg):
                    return self._call("create_ticket", title=EMAIL.sub("", msg).strip()[:80], description=msg, email=email and email[0])
                return "ask_ticket"
        if "save_lead" in hint.tools:
            wants = _asked(history, "ask_lead") or _LEAD.search(msg) or (_YES.match(msg) and _asked(history, "offer"))
            if EMAIL.search(msg) and self._name(msg):
                phone = PHONE.search(EMAIL.sub("", msg))
                topic = next((m["text"] for m in reversed(history) if m["role"] == "visitor" and not EMAIL.search(m["text"])), msg)
                return self._call("save_lead", name=self._name(msg), email=(EMAIL.search(msg) or [""])[0], phone=phone and phone[0].strip(), interest=topic[:300])
            if wants and not (question and hint.hits):
                return "ask_lead"
        if _THANKS.match(msg):
            return "thanks"
        return None

    @staticmethod
    def _call(tool: str, **args) -> ToolCall:
        return ToolCall("call_1", tool, json.dumps({k: v for k, v in args.items() if v}))

    @staticmethod
    def _name(msg: str) -> str | None:
        m = _NAME.search(msg)
        if m:
            words = [w for w in m[1].split() if w.lower() not in ("and", "my", "email", "hai", "interested", "looking", "है")]
            return " ".join(words) or None
        rest = PHONE.sub("", EMAIL.sub("", msg)).strip(" ,.-\n")
        words = [w for w in re.split(r"[\s,]+", rest) if w]
        return " ".join(words) if 1 <= len(words) <= 3 and all(w[0].isalpha() for w in words) else None

    def _answer(self, hint: Hint, lang: str) -> str:
        """Quote the best lines. Every specific word of the question must appear in the passage, otherwise say we do not know."""
        own = {w for w in keywords(hint.message) if not w.isdigit()}
        # A question that stands on its own is searched as written. Only a bare "and the price?" borrows earlier words.
        tries = [hint.message, hint.search_text] if own - _GENERIC else [hint.search_text, hint.message]
        for text in tries:
            best = self._find(text, hint.hits) if text else None
            if best:
                break
        if not best:
            offer = _say("offer", lang) if {"save_lead", "create_ticket"} & set(hint.tools) else ""
            return f"{NO_ANSWER}{_say('none', lang)}{offer}"
        _, n, picked = best
        if len(picked) > 1 and any(p.startswith("- ") for p in picked):
            return "\n".join(f"{p if p.startswith('- ') else '- ' + p} [{n}]" for p in picked)
        return " ".join(picked).removeprefix("- ") + f" [{n}]"

    def _find(self, question: str, hits: list[Hit]) -> tuple[float, int, list[str]] | None:
        wanted = {w for w in keywords(question) if not w.isdigit()}
        price = _PRICE in wanted or "how much" in question.lower()
        specific = wanted - _GENERIC
        strong = get_embedder().strong
        best: tuple[float, int, list[str]] | None = None
        for n, hit in enumerate(hits, 1):
            context = set(tokenize(f"{hit.title} {hit.heading}"))
            have = context | set(tokenize(hit.text))
            missing = len(specific - have)
            clear = hit.similarity >= strong
            if missing > ((len(specific) + 1) // 3 if clear else 0) or not (specific & have or clear or (not specific and len(wanted & have) >= max(1, len(wanted) * 0.6))):
                continue
            if hit.type == "answer" and "Answer: " in hit.text:
                lines, start = [hit.text.split("Answer: ", 1)[1]], 0.3
            else:
                lines, start = [x.strip() for x in re.split(r"(?<=[.!?।])\s+|\n+", hit.text) if x.strip()], 0.0
            scores = [len(wanted & set(tokenize(x))) + (1.2 if price and re.search(r"[₹$€£]\s?\d", x) else 0) + 0.01 * (len(lines) - i) for i, x in enumerate(lines)]
            top = max(scores)
            covered = len(wanted & have) / max(len(wanted), 1)
            keep = [i for i, x in enumerate(scores) if x >= max(top - 0.5, 0.5)][:4] or [0, 1]
            if len(keep) == 1 and len(lines[keep[0]]) < 70 and not _ROW.match(lines[keep[0]]):
                keep.append(keep[0] + 1)
            score = covered - 0.4 * missing + 0.25 * min(top, 4) + 3 * hit.similarity - 0.03 * n + start
            if best is None or score > best[0]:
                best = (score, n, [self._pretty(lines[i]) for i in keep if i < len(lines)])
        return best

    @staticmethod
    def _pretty(line: str) -> str:
        """Table rows are stored as "Service: Basic; Price: 699". Lead with the name."""
        if not _ROW.match(line):
            return line
        cells = [c.split(": ", 1) for c in line.split("; ") if ": " in c]
        return f"- **{cells[0][1]}**: " + ", ".join(f"{k} {v}" for k, v in cells[1:])
