"""Read files and pages that strangers made in a separate process.

A small file can be built to need hours, tens of gigabytes, or to crash the PDF library. In here that ends one
short-lived process with a time and memory limit, not the app. PDFium must also never run in two threads at once.
"""

import asyncio
import json
import os
import sys
from contextlib import suppress
from dataclasses import asdict
from pathlib import Path

from app.knowledge.extract import MAX_CHARS, Block, Extracted, UnreadableFile, extract_file, extract_html

SECONDS, MEMORY = 60, 1536 * 1024 * 1024
MAX_LINKS = 2000
# Not our own environment: the process that opens a hostile file gets no keys or passwords. Windows needs SYSTEMROOT.
_ENV = {"PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"} | {k: os.environ[k] for k in ("SYSTEMROOT",) if k in os.environ}
_ROOT = Path(__file__).resolve().parents[2]


async def _read(kind: str, data: bytes, name: str) -> dict:
    proc = await asyncio.create_subprocess_exec(
        sys.executable, "-m", "app.knowledge.isolate", cwd=_ROOT, env=_ENV,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    try:
        async with asyncio.timeout(SECONDS):
            out, _ = await proc.communicate(json.dumps([kind, name]).encode() + b"\n" + data)
    except TimeoutError:
        out = b""
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode != 0 or not out:
        raise UnreadableFile("This content is too complicated to read. Save it in a simpler form, for example as plain text.")
    result = json.loads(out)
    if "error" in result:
        raise UnreadableFile(result["error"])
    return result


def _doc(d: dict) -> Extracted:
    return Extracted(d["title"], [Block(**b) for b in d["blocks"]])


async def read_file(data: bytes, filename: str) -> Extracted:
    return _doc((await _read("file", data, filename))["doc"])


async def read_page(html: bytes, url: str) -> tuple[Extracted, list[str]]:
    result = await _read("page", html, url)
    return _doc(result["doc"]), result["links"]


def main() -> None:
    with suppress(ImportError, ValueError):  # not every development computer has these limits, every server does
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        resource.setrlimit(resource.RLIMIT_CPU, (SECONDS, SECONDS))
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY, MEMORY))
    kind, name = json.loads(sys.stdin.buffer.readline())
    data = sys.stdin.buffer.read()
    links: list[str] = []
    try:
        if kind == "file":
            doc = extract_file(data, name)
        else:
            doc, links = extract_html(data, name)
        if sum(len(b.text) for b in doc.blocks) > MAX_CHARS:
            raise UnreadableFile("This file has too much text. Split it into smaller files.")
        result = {"doc": asdict(doc), "links": list(dict.fromkeys(links))[:MAX_LINKS]}
    except UnreadableFile as exc:
        result = {"error": str(exc)}
    sys.stdout.write(json.dumps(result))
    sys.stdout.flush()
    os._exit(0)  # skip the slow clean-up of large documents


if __name__ == "__main__":
    main()
