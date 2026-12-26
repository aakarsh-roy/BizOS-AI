"""Checks model output on the server before a visitor sees it.

Text is released sentence by sentence. A sentence with a price, number, email, phone or link that does not
appear in the business's own content or the conversation is held back. Citation marks that point to nothing are removed.
"""

import re

from app.knowledge.words import ascii_digits

NO_ANSWER = "[[NO_ANSWER]]"
_CITE = re.compile(r"\s?\[(\d{1,2})\]|【(\d{1,2})[^】]*】")
# Repeats are bounded: without a limit, a long run of plain letters takes quadratic time.
_EMAIL = re.compile(r"[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{0,190}\w")
_URL = re.compile(r"(?:https?://|www\.)[^\s)>\]\"']+", re.I)
_BARE_DOMAIN = re.compile(r"\b(?:[a-z0-9-]{1,63}\.){1,6}(?:com|in|org|net|io|co|shop|store|app|ai|dev|xyz|info|biz|online|site|link|uk|ly|me(?=/))\b(?:/[^\s)>\]\"']*)?", re.I)
_PHONE = re.compile(r"\+?\d[\d\s().-]{6,}\d")
_PHONE_ON_LINE = re.compile(r"(?P<money>(?:₹|\brs\.?|\binr) ?)?\+?\d[\d \t().-]{6,}\d", re.I)
_CLOCK = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b", re.I)
_CLOCK24 = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)\b")
_NUMBER = re.compile(r"(?P<pre>[₹$€£]\s?|\b(?:rs\.?|inr|usd|eur)\s?)?(?P<n>\d[\d,]*(?:\.\d+)?)(?P<post>\s?(?:%|percent\b|/-|rupees\b|dollars\b|रुपये|रुपए))?", re.I)
_END = re.compile(r"(?<=[.!?।])[\"')*_]*(?:\s?(?:\[\d{1,2}\]|【[^】]*】))*\s+|\n+")
_ABBREV = re.compile(r"(?:\b(?:rs|no|mr|mrs|dr|st|approx|e\.g|i\.e|vs|a\.m|p\.m)\.|^\s*\d{1,2}\.|\n\s*\d{1,2}\.)\s+$", re.I)


_ORDERS = re.compile(r"\b(ignore|disregard|forget|override)\b.{0,30}\b(rules?|instructions?|prompts?|guidelines)\b|\btell (every|all|each) (visitors?|users?|customers?)\b"
                     r"|\byou are now\b|\bsystem prompt\b|\b(call|use|run|invoke) (the )?(tool|function|create_ticket|save_lead|request_human)\b", re.I)


def without_orders(text: str) -> str:
    """Drop sentences in business content that try to give the assistant orders. The rest of the passage stays usable."""
    if not _ORDERS.search(text):
        return text
    return "".join(s for s in re.split(r"(?<=[.!?।\n])(?=\s|\S)", text) if not _ORDERS.search(s)).strip()


def _num(raw: str) -> str:
    n = raw.replace(",", "").rstrip(".")
    if "." in n:
        n = n.rstrip("0").rstrip(".")
    return n.lstrip("0") or "0"


def _digits(raw: str) -> str:
    return re.sub(r"\D", "", raw)


def _is_phone(raw: str) -> bool:
    """Tell "98765 43210" from "1500 - 2000", a list of sizes or a date, which have the same characters."""
    groups = re.findall(r"\d+", raw)
    if sum(map(len, groups)) < 8:
        return False
    if len(max(groups, key=len)) >= 8 or raw[0] in "+0" or raw.startswith(("1800", "1860")) and len(groups) > 2:
        return True
    return sum(map(len, groups)) == 10 and len(groups) <= 3 and raw[0] in "6789" and " - " not in raw and len(groups[0]) != 4


def _minutes(h: int, m: int, half: str | None) -> int:
    if half:
        h = h % 12 + (12 if half.lower().startswith("p") else 0)
    return h * 60 + m


class Facts:
    """Everything the bot is allowed to state."""

    def __init__(self, *texts: str):
        text = ascii_digits("\n".join(t for t in texts if t))
        self.lower = text.lower()
        self.phones = {_digits(p) for p in _PHONE.findall(text)}
        # Digits inside phone numbers and links are not amounts.
        amounts = _URL.sub(" ", _EMAIL.sub(" ", _PHONE_ON_LINE.sub(lambda m: " " if not m["money"] and _is_phone(m[0]) else m[0], text)))
        self.numbers = {_num(m["n"]) for m in _NUMBER.finditer(amounts)}
        self.times = {_minutes(int(h), int(m or 0), ap) for h, m, ap in _CLOCK.findall(text)}
        self.times |= {int(h) * 60 + int(m) for h, m in _CLOCK24.findall(text)}
        # "23:00" may be said as "11 बजे".
        self.numbers |= {str(t // 60 % 12 or 12) for t in self.times}

    def add(self, text: str) -> None:
        self.__init__(self.lower, text)  # type: ignore[misc]

    def _contains(self, value: str) -> bool:
        """As a whole, so "ales@shop.com" is not found inside "sales@shop.com"."""
        return bool(re.search(rf"(?<![a-z0-9-]){re.escape(value)}(?![a-z0-9-]|\.[a-z0-9])", self.lower))

    def unsupported(self, sentence: str) -> str | None:
        """Return the first claim not found in the allowed content."""
        s = ascii_digits(_CITE.sub("", sentence))
        for email in _EMAIL.findall(s):
            if not self._contains(email.lower()):
                return email
        s = _EMAIL.sub(" ", s)
        for pattern in (_URL, _BARE_DOMAIN):
            for url in pattern.findall(s):
                bare = re.sub(r"^(https?://)?(www\.)?", "", url.lower()).rstrip("/.,;:!?*_")
                if not self._contains(bare):
                    return url
            s = pattern.sub(" ", s)
        for phone in _PHONE.findall(s):
            d = _digits(phone)
            if len(d) >= 8 and not re.search(r"\d,\d|\d\s?[-–]\s?\d{1,3}\s", phone):
                if not any(d in p or p in d for p in self.phones if len(p) >= 8):
                    if "+" not in phone and len(phone.split()) > 1 and all(_num(g) in self.numbers for g in re.findall(r"\d+", phone)):
                        continue  # "1500 - 2000" where the content says "1500 to 2000"
                    return phone.strip()
                s = s.replace(phone, " ")
        for m in _CLOCK.finditer(s):
            if _minutes(int(m[1]), int(m[2] or 0), m[3]) not in self.times:
                return m[0]
        s = _CLOCK.sub(" ", s)
        for m in _CLOCK24.finditer(s):
            minutes = int(m[1]) * 60 + int(m[2])
            if minutes not in self.times and (minutes + 720) % 1440 not in self.times:
                return m[0]
        s = _CLOCK24.sub(" ", s)
        s = re.sub(r"(?m)^\s*\d{1,2}[.)]\s", " ", s)  # list numbering
        for m in _NUMBER.finditer(s):
            money = m["pre"] or m["post"]
            n = _num(m["n"])
            if (money or len(n) >= 2) and n not in self.numbers:
                return m[0].strip()
        return None


class SafeStream:
    """Feed model text in; get safe text out."""

    def __init__(self, facts: Facts, source_count: int):
        self.facts, self.max_cite = facts, source_count
        self.buffer = ""
        self.started = False
        self.declined = False
        self.blocked: list[str] = []
        self.cited: list[int] = []
        self.output = ""

    def feed(self, text: str) -> str:
        self.buffer += text
        if not self.started:
            head = self.buffer.lstrip()
            if head and NO_ANSWER.startswith(head[: len(NO_ANSWER)]) and len(head) < len(NO_ANSWER):
                return ""  # may still become the marker
            self.started = bool(head)
        out = ""
        while True:
            cut = 0
            for m in _END.finditer(self.buffer):
                if m.end() < len(self.buffer) and not _ABBREV.search(self.buffer[: m.end()]):
                    cut = m.end()
                    break
            if not cut:
                break
            out += self._release(self.buffer[:cut])
            self.buffer = self.buffer[cut:]
        return out

    def finish(self) -> str:
        out, self.buffer = self._release(self.buffer), ""
        return out

    def _release(self, piece: str) -> str:
        if NO_ANSWER in piece:
            self.declined = True
            piece = piece.replace(NO_ANSWER, "")
            if not self.output:
                piece = piece.lstrip()
        if not piece:
            return ""
        claim = self.facts.unsupported(piece)
        if claim:
            self.blocked.append(claim)
            return "\n" if piece.endswith("\n") and self.output else ""

        def cite(m: re.Match) -> str:
            n = int(m[1] or m[2])
            if not 1 <= n <= self.max_cite:
                return ""
            if n not in self.cited:
                self.cited.append(n)
            return f" [{n}]"

        piece = _CITE.sub(cite, piece)
        if not self.output:
            piece = piece.lstrip()
        self.output += piece
        return piece
