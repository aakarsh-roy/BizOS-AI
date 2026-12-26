"""Group blocks under the same heading into passages that make sense on their own."""

import re
from dataclasses import dataclass

from app.knowledge.extract import Extracted

TARGET, OVERLAP = 450, 100


@dataclass
class Passage:
    text: str
    heading: str

    def for_search(self, title: str) -> str:
        """Title and heading are searched together with the text ("Delhi" under "Store hours")."""
        return "\n".join(p for p in (title, self.heading, self.text) if p)


def _split_long(text: str) -> list[str]:
    parts, current = [], ""
    pieces = re.split(r"((?<=[.!?।])\s+|\n+)", text)
    for sentence, before in zip(pieces[::2], ["", *pieces[1::2]], strict=False):
        glue = "\n" if "\n" in before else " "
        while len(sentence) > TARGET:  # no punctuation at all
            cut = sentence.rfind(" ", 0, TARGET)
            cut = cut if cut > TARGET // 2 else TARGET
            if current:
                parts.append(current)
                current = ""
            parts.append(sentence[:cut])
            sentence = sentence[cut:].lstrip()
        if current and len(current) + len(sentence) + 1 > TARGET:
            parts.append(current)
            # Repeat the end of the previous part, but never half a table row or list item.
            tail = "" if glue == "\n" else current[-OVERLAP:]
            space = tail.find(" ")
            current = (tail[space + 1:] + " " if space >= 0 else "") + sentence
        else:
            current = f"{current}{glue}{sentence}".strip()
    if current:
        parts.append(current)
    return parts


def make_passages(doc: Extracted) -> list[Passage]:
    out: list[Passage] = []
    heading, buffer = None, ""

    def flush():
        nonlocal buffer
        if buffer.strip():
            for part in (_split_long(buffer) if len(buffer) > TARGET else [buffer]):
                out.append(Passage(part.strip(), heading or ""))
        buffer = ""

    for block in doc.blocks:
        if block.heading != heading or len(buffer) + len(block.text) > TARGET:
            flush()
            heading = block.heading
        buffer += ("\n" if buffer else "") + block.text
    flush()
    # A very short passage is merged into its neighbour, with its heading kept in the text.
    merged: list[Passage] = []
    for p in out:
        if merged and len(p.text) < 80 and len(merged[-1].text) < TARGET and p.heading.split(" > ")[0] == merged[-1].heading.split(" > ")[0]:
            label = p.heading.split(" > ")[-1]
            joined = p.text if p.heading == merged[-1].heading or not label else f"{label}: {p.text}"
            merged[-1] = Passage(f"{merged[-1].text}\n{joined}", merged[-1].heading)
        else:
            merged.append(p)
    return merged
