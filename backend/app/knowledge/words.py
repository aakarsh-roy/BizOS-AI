"""Word handling shared by keyword search, the built-in answers and the fact guard. English, Hindi and Hinglish."""

import re
import unicodedata

_TOKEN = re.compile(r"[a-z0-9\u00c0-\u024f\u0900-\u0963\u0966-\u097f\u0980-\u0dff]+")
_DIGITS = {ord(c): str(unicodedata.digit(c)) for c in map(chr, range(0x0660, 0x0E00)) if unicodedata.category(c) == "Nd"}

STOP = set("""a an the and or but if then than so of to in on at for from by with as is are was were be been being am do does did i me my we us our you your he she it its
they them their this that these those there here what which who whom when where why how can could would should will shall may might must not no yes please hi
hello hey thanks thank just about into over under also any some have has had get got give tell know want need like let im ive id dont doesnt cant whats hows है
हैं का की के को में से पर और या यह वह क्या कैसे कब कहाँ कहां कौन मुझे मेरा मेरी आप आपका आपकी हम हो होता होती था थी थे ने भी तो एक कर करें करना सकते सकता सकती
hai hain ka ki ke ko mein me se par aur ya yeh ye woh wo kya kaise kab kahan kaun mujhe mera meri aap aapka aapki hum ho hota hoti tha thi ne bhi toh ek kar
kare karna sakte sakta sakti chahiye batao bataiye bata do hu hoon kitna kitne kitni""".split()) - {"kab", "कब", "kitna", "kitne", "kitni", "kahan", "कहाँ", "कहां"}  # noqa: SIM905

# Common Hindi and Hinglish shopping words, so a Hindi question finds an English document by keyword.
HINDI = {
    "kitna": "price", "kitne": "price", "kitni": "price", "daam": "price", "keemat": "price", "kimat": "price", "rate": "price",
    "paisa": "price", "paise": "price", "कितना": "price", "कितने": "price", "कितनी": "price", "दाम": "price", "कीमत": "price", "मूल्य": "price",
    "kab": "hours", "कब": "hours", "samay": "hours", "timing": "hours", "timings": "hours", "khulta": "open", "khulti": "open", "khula": "open", "khulte": "open",
    "band": "close", "समय": "hours", "खुलता": "open", "खुलती": "open", "खुलते": "open", "खुला": "open", "बंद": "close",
    "wapas": "return", "wapsi": "return", "vapas": "return", "वापस": "return", "वापसी": "return", "रिफंड": "refund",
    "dukaan": "shop", "dukan": "shop", "दुकान": "shop", "kahan": "address", "pata": "address", "कहाँ": "address", "कहां": "address", "पता": "address",
    "bhugtan": "payment", "भुगतान": "payment", "kist": "emi", "किस्त": "emi", "delivery": "delivery", "डिलीवरी": "delivery", "डिलिवरी": "delivery",
    "marammat": "repair", "theek": "repair", "मरम्मत": "repair", "ठीक": "repair", "सर्विस": "service", "वारंटी": "warranty", "गारंटी": "warranty",
    "cycle": "bike", "saikil": "bike", "साइकिल": "bike", "साइकल": "bike", "bacche": "kids", "bachche": "kids", "बच्चों": "kids", "बच्चे": "kids",
    "kiraya": "rental", "किराया": "rental", "किराये": "rental", "din": "days", "दिन": "days", "muft": "free", "मुफ्त": "free", "फ्री": "free",
    "ghar": "home", "घर": "home", "chhoot": "discount", "छूट": "discount", "itvaar": "sunday", "ravivar": "sunday", "रविवार": "sunday", "संडे": "sunday",
}
_SYNONYM = {"cost": "price", "fee": "price", "pricing": "price", "timing": "hour", "phone": "phone", "telephone": "phone",
            "mobile": "phone", "contact": "contact", "location": "address", "located": "address", "bicycle": "bike", "cycle": "bike",
            "children": "kid", "child": "kid", "rent": "rental", "shipping": "delivery", "ship": "delivery", "deliver": "delivery",
            "opening": "open", "closing": "close", "refunds": "refund", "electrical": "electric", "ebike": "electric", "instalment": "emi",
            "instalments": "emi", "installment": "emi", "scratch": "damage",
            "pick": "pickup", "cancellation": "cancel"}


def ascii_digits(text: str) -> str:
    return text.translate(_DIGITS)


def _stem(w: str) -> str:
    if len(w) <= 3 or not w.isascii() or w.isdigit():
        return w
    for suffix, keep in (("ies", "y"), ("sses", "ss"), ("ing", ""), ("edly", ""), ("ed", ""), ("es", ""), ("s", "")):
        if w.endswith(suffix) and len(w) - len(suffix) >= 3 and not (suffix == "s" and w.endswith("ss")):
            root = w[: -len(suffix)] + keep
            if suffix in ("ing", "ed") and len(root) > 3 and root[-1] == root[-2] and root[-1] not in "ls":
                root = root[:-1]
            return root[:-1] if len(root) > 4 and root.endswith("e") else root
    return w[:-1] if len(w) > 4 and w.endswith("e") else w


_STEM_SYNONYM: dict[str, str] = {}


def tokenize(text: str) -> list[str]:
    if not _STEM_SYNONYM:
        _STEM_SYNONYM.update({_stem(k): _stem(v) for k, v in _SYNONYM.items()})
    out = []
    for w in _TOKEN.findall(ascii_digits(text.lower()).replace("'", "").replace("’", "")):
        w = _stem(HINDI.get(w, w))
        out.append(_STEM_SYNONYM.get(w, w))
    return out


def keywords(text: str) -> list[str]:
    """Meaningful words of a question."""
    out = []
    for w in _TOKEN.findall(ascii_digits(text.lower()).replace("'", "").replace("’", "")):
        if w in STOP or (len(w) < 2 and not w.isdigit()):
            continue
        s = _stem(HINDI.get(w, w))
        out.append(_STEM_SYNONYM.get(s, s) if _STEM_SYNONYM else tokenize(w)[0])
    return list(dict.fromkeys(out))


_HINGLISH = set("""hai hain kya kaise kab kahan kitna kitne kitni aap aapka aapki mujhe mera meri chahiye nahi nahin batao bataiye karna karte karo hoga milega milta sakta sakte
kaun kyun kyu ghar dukaan wapas paisa paise khulta khulte band haan accha theek raha rahe hoon bhai yaar kripya""".split())  # noqa: SIM905


def detect_language(text: str) -> str:
    """'hi' Devanagari, 'hinglish' Hindi in Latin letters, otherwise 'other'."""
    letters = [c for c in text if c.isalpha() or "\u0900" <= c <= "\u097f"]
    if letters and sum("\u0900" <= c <= "\u097f" for c in letters) / len(letters) > 0.3:
        return "hi"
    words = re.findall(r"[a-z]+", text.lower())
    return "hinglish" if sum(w in _HINGLISH for w in words) >= (1 if len(words) <= 3 else 2) else "other"
