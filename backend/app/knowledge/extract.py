"""Turn files and web pages into headed blocks of text."""

import io
import re
import zipfile
from dataclasses import dataclass, field

from bs4 import BeautifulSoup, NavigableString, Tag


class UnreadableFile(Exception):
    """The file cannot be used. The message is shown to the owner."""


@dataclass
class Block:
    text: str
    heading: str = ""


@dataclass
class Extracted:
    title: str
    blocks: list[Block] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "\n".join(b.text for b in self.blocks)


MAX_PDF_PAGES = 400
MAX_CHARS = 2_000_000
# Titles, headings and column names are repeated with every passage or row, so long ones would multiply the size.
MAX_LABEL = 150
_WS = re.compile(r"[ \t\u00a0]+")


def _clean(text: str) -> str:
    text = text.replace("\x00", "").replace("\u00ad", "").replace("\r", "\n")
    text = "\n".join(_WS.sub(" ", line).strip() for line in text.split("\n"))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def detect_type(data: bytes, filename: str) -> str:
    """Trust the content, not the extension."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if data[:5] == b"%PDF-":
        return "pdf"
    if data[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                if "word/document.xml" not in z.namelist():
                    raise UnreadableFile("This file is not a Word document.")
                if sum(i.file_size for i in z.infolist()) > 120_000_000 or len(z.infolist()) > 5000:
                    raise UnreadableFile("This file expands to a size that is too large.")
        except zipfile.BadZipFile:
            raise UnreadableFile("This Word document is damaged.") from None
        return "docx"
    if ext in ("txt", "md") and b"\x00" not in data[:4096]:
        return "txt"
    if ext == "doc":
        raise UnreadableFile("Old .doc files are not supported. Save it as .docx and upload again.")
    raise UnreadableFile("Upload a PDF, Word (.docx) or text file.")


def extract_file(data: bytes, filename: str) -> Extracted:
    kind = detect_type(data, filename)
    out = {"pdf": _pdf, "docx": _docx, "txt": _txt}[kind](data)
    out.title = filename
    if len(out.text.strip()) < 10:
        raise UnreadableFile("We found no readable text. If this is a scan, upload a version with selectable text."
                             if kind == "pdf" else "This file has no readable text.")
    return out


def _pdf(data: bytes) -> Extracted:
    import pypdfium2 as pdfium
    try:
        doc = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as exc:
        if "password" in str(exc).lower():
            raise UnreadableFile("This PDF is password protected. Remove the password and upload again.") from None
        raise UnreadableFile("This PDF is damaged and cannot be read.") from None
    try:
        if len(doc) > MAX_PDF_PAGES:
            raise UnreadableFile(f"This PDF has more than {MAX_PDF_PAGES} pages. Split it into smaller files.")
        blocks, total = [], 0
        for number in range(len(doc)):
            page = doc[number]
            textpage = page.get_textpage()
            text = _clean(textpage.get_text_bounded())
            textpage.close()
            page.close()
            total += len(text)
            if total > MAX_CHARS:
                raise UnreadableFile("This file has too much text. Split it into smaller files.")
            blocks += _split_plain(text, f"Page {number + 1}")
        return Extracted("", blocks)
    finally:
        doc.close()


def _docx(data: bytes) -> Extracted:
    from docx import Document
    from docx.table import Table
    try:
        doc = Document(io.BytesIO(data))
    except Exception:
        raise UnreadableFile("This Word document is damaged and cannot be read.") from None
    blocks: list[Block] = []
    path: dict[int, str] = {}
    for item in doc.iter_inner_content():
        if isinstance(item, Table):
            rows = [[_clean(c.text) for c in r.cells] for r in item.rows]
            blocks.append(Block(_table_text(rows), _join(path)))
            continue
        text = _clean(item.text)
        if not text:
            continue
        style = (item.style.name if item.style else "") or ""
        level = re.match(r"(?:Heading (\d)|(Title))", style)
        if level:
            _set_heading(path, int(level.group(1) or 0), text)
        else:
            blocks.append(Block(text, _join(path)))
    return Extracted("", [b for b in blocks if b.text])


def _txt(data: bytes) -> Extracted:
    for encoding in ("utf-8-sig", "utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8", "cp1252"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        text = data.decode("utf-8", errors="replace")
    if len(text) > MAX_CHARS:
        raise UnreadableFile("This file has too much text. Split it into smaller files.")
    return Extracted("", _split_plain(_clean(text), ""))


def _split_plain(text: str, base: str) -> list[Block]:
    """Plain text: markdown headings and short stand-alone title lines become headings."""
    blocks: list[Block] = []
    heading, buffer = base, []  # type: str, list[str]

    def flush():
        if buffer:
            blocks.append(Block("\n".join(buffer).strip(), heading))
            buffer.clear()

    lines = text.split("\n")
    for i, line in enumerate(lines):
        marked = re.match(r"^#{1,6}\s+(.+)", line)
        before = not lines[i - 1].strip() if i else True
        title = (before and 3 <= len(line) <= 70 and not re.search(r"[.!?,;:|]$", line) and not re.match(r"^[-*•\d]", line)
                 and i + 1 < len(lines) and lines[i + 1].strip() and (line.istitle() or line.isupper() or len(line.split()) <= 6)
                 and line[:1].isupper())
        if marked or title:
            flush()
            name = (marked.group(1) if marked else line).strip()[:MAX_LABEL]
            heading = f"{base} > {name}" if base else name
        elif line.strip():
            buffer.append(line)
        else:
            flush()
    flush()
    return blocks


def _set_heading(path: dict[int, str], level: int, text: str) -> None:
    for key in [k for k in path if k >= level]:
        del path[key]
    path[level] = text[:MAX_LABEL]


def _join(path: dict[int, str]) -> str:
    return " > ".join(path[k] for k in sorted(path))


def _table_text(rows: list[list[str]]) -> str:
    """Repeat the header with each value, so a row still makes sense on its own."""
    rows = [r for r in rows if any(c for c in r)]
    if len(rows) > 1 and len(rows[0]) > 1 and all(rows[0]) and max(map(len, rows[0])) <= MAX_LABEL:
        head = rows[0]
        return "\n".join("; ".join(f"{h}: {c}" for h, c in zip(head, r, strict=False) if c) for r in rows[1:])
    return "\n".join(" | ".join(dict.fromkeys(c for c in r if c)) for r in rows)


_DROP = ["script", "style", "noscript", "template", "svg", "iframe", "form", "button", "nav", "dialog", "select"]
_BLOCK = {"p", "li", "dd", "dt", "blockquote", "pre", "figcaption", "address", "td", "div", "section", "article", "main", "summary", "details", "label"}


def extract_html(html: bytes | str, url: str) -> tuple[Extracted, list[str]]:
    """Return the page's content and its links."""
    soup = BeautifulSoup(html, "lxml")
    links = [str(a["href"]) for a in soup.find_all("a", href=True)]
    title = _clean(soup.title.get_text()).replace("\n", " ")[:MAX_LABEL] if soup.title else ""
    description = soup.find("meta", attrs={"name": "description"})
    for tag in soup(_DROP):
        tag.decompose()
    for tag in [*soup.find_all(None, {"aria-hidden": "true"}), *soup.find_all(None, {"hidden": True})]:
        if not tag.decomposed:
            tag.decompose()
    root = soup.body or soup
    # The footer often holds address, phone and opening hours, so it is kept as its own section.
    footer = root.find("footer")
    footer_text = _clean(footer.get_text("\n")) if footer else ""
    if footer:
        footer.decompose()
    header = root.find("header", recursive=False)
    if header and not header.find("h1"):
        header.decompose()
    main = root.find("main") or root.find(None, {"role": "main"}) or root

    path: dict[int, str] = {}
    blocks: list[Block] = []

    def add(text: str, bullet: bool = False):
        text = _clean(text).replace("\n", " ")
        if len(text) > 1:
            blocks.append(Block(("- " if bullet else "") + text, _join(path)))

    def walk(node: Tag):
        inline: list[str] = []

        def flush():
            if inline:
                add(" ".join(inline))
                inline.clear()

        for child in node.children:
            if isinstance(child, NavigableString):
                if type(child) is NavigableString and child.strip():
                    inline.append(str(child))
            elif isinstance(child, Tag):
                name = child.name
                if re.fullmatch(r"h[1-6]", name):
                    flush()
                    text = _clean(child.get_text(" "))
                    if text:
                        _set_heading(path, int(name[1]), text.replace("\n", " "))
                elif name == "table":
                    flush()
                    rows = [[_clean(c.get_text(" ")) for c in tr.find_all(["th", "td"])] for tr in child.find_all("tr")]
                    text = _table_text(rows)
                    if text:
                        blocks.append(Block(text, _join(path)))
                elif name in _BLOCK or child.find(list(_BLOCK) + ["table", "h1", "h2", "h3", "h4", "ul", "ol"]):
                    flush()
                    if name == "li" and not child.find(["ul", "ol", "p", "div"]):
                        add(child.get_text(" "), bullet=True)
                    else:
                        walk(child)
                elif name == "br":
                    inline.append("\n")
                else:
                    inline.append(child.get_text(" "))
        flush()

    walk(main)
    if sum(len(b.text) for b in blocks) < 200 and description and description.get("content"):
        blocks.insert(0, Block(_clean(str(description["content"]))))  # only useful when the page itself says little
    if footer_text:
        blocks.append(Block(footer_text.replace("\n", " | ")[:1500], "Page footer"))
    seen: set[str] = set()
    unique = []
    for b in blocks:
        if b.text not in seen:
            seen.add(b.text)
            unique.append(b)
    return Extracted(title or url, unique), links
