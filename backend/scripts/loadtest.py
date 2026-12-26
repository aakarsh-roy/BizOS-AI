"""Load test of the public chat API.

    python scripts/loadtest.py --url http://localhost:8000 --bot PUBLIC_ID --conversations 50 --turns 4

Start the API with high WIDGET_* limits first, because every simulated visitor shares one address.
`--serve-model 9100` starts a stand-in for the AI provider with realistic delays, so the full answer path is
measured without cost: run the API with LLM_BASE_URL=http://localhost:9100/v1 LLM_API_KEY=x.
"""

import argparse
import asyncio
import json
import random
import statistics
import time
import uuid

import httpx

QUESTIONS = ["What does a basic service cost?", "And how long does it take?",
             "Do you deliver to Nagpur?", "What is the deposit for renting a mountain bike?", "Can I return a helmet?", "When are you open?"]


async def serve_model(port: int, first_token: float, per_token: float) -> None:
    async def handle(reader, writer):
        try:
            head = await reader.readuntil(b"\r\n\r\n")
            length = int(next((line.split(b":")[1] for line in head.split(b"\r\n") if line.lower().startswith(b"content-length")), b"0"))
            await reader.readexactly(length)
            await asyncio.sleep(random.uniform(0.6, 1.4) * first_token)
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n")
            for word in ("Here", "is", "what", "I", "found", "in", "our", "information", "about", "that", "question", "today.") * 5:
                writer.write(f"data: {json.dumps({'choices': [{'delta': {'content': word + ' '}}]})}\n\n".encode())
                await writer.drain()
                await asyncio.sleep(per_token)
            writer.write(b'data: {"choices":[],"usage":{"prompt_tokens":1500,"completion_tokens":60}}\n\ndata: [DONE]\n\n')
            await writer.drain()
        except (ConnectionError, asyncio.IncompleteReadError):
            pass
        finally:
            writer.close()
    server = await asyncio.start_server(handle, "127.0.0.1", port, backlog=512)
    print(f"stand-in model on http://127.0.0.1:{port}/v1")
    await server.serve_forever()


async def visitor(client: httpx.AsyncClient, bot: str, turns: int, think: float, out: list[dict]) -> None:
    r = await client.post("/api/widget/session", json={"bot_id": bot})
    r.raise_for_status()
    auth, conversation = {"Authorization": f"Bearer {r.json()['token']}"}, None
    for _ in range(turns):
        started, first, status, text = time.perf_counter(), None, "ok", 0
        try:
            async with client.stream("POST", "/api/widget/chat", headers=auth, json={
                    "message": random.choice(QUESTIONS), "conversation_id": conversation, "client_id": uuid.uuid4().hex}) as resp:
                if resp.status_code != 200:
                    status = str(resp.status_code)
                async for line in resp.aiter_lines():
                    if line.startswith("data: "):
                        event = json.loads(line[6:])
                        if event["type"] == "start":
                            conversation = event["conversation_id"]
                        elif event["type"] == "delta":
                            first = first or time.perf_counter() - started
                            text += len(event["text"])
                        elif event["type"] == "error":
                            status = event["code"]
                if status == "ok" and not text:
                    status = "empty"
        except httpx.HTTPError as exc:
            status = type(exc).__name__
        out.append({"status": status, "first": first, "total": time.perf_counter() - started})
        await asyncio.sleep(random.uniform(0.5, 1.5) * think)


def line(name: str, values: list[float]) -> str:
    q = statistics.quantiles(values, n=100) if len(values) > 1 else [0] * 99
    return f"{name:<14} median {statistics.median(values) * 1000:6.0f} ms   p95 {q[94] * 1000:6.0f} ms   p99 {q[98] * 1000:6.0f} ms   max {max(values) * 1000:6.0f} ms"


async def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--url", default="http://localhost:8000")
    p.add_argument("--bot")
    p.add_argument("--conversations", type=int, default=50)
    p.add_argument("--turns", type=int, default=4)
    p.add_argument("--think", type=float, default=0.5, help="average pause between messages, in seconds")
    p.add_argument("--serve-model", type=int)
    p.add_argument("--first-token", type=float, default=0.4)
    p.add_argument("--per-token", type=float, default=0.008)
    args = p.parse_args()
    if args.serve_model:
        await serve_model(args.serve_model, args.first_token, args.per_token)
        return
    out: list[dict] = []
    started = time.perf_counter()
    async with httpx.AsyncClient(base_url=args.url, timeout=90, headers={"Origin": args.url}, limits=httpx.Limits(max_connections=1000)) as client:
        bot = args.bot or (await client.get("/api/public/brand")).json()["demo_bot_id"]
        await asyncio.gather(*(visitor(client, bot, args.turns, args.think, out) for _ in range(args.conversations)))
    seconds = time.perf_counter() - started
    good = [r for r in out if r["status"] == "ok"]
    print(f"{args.conversations} conversations at once, {args.turns} messages each: {len(out)} messages in {seconds:.1f} s ({len(out) / seconds:.1f} per second)")
    print(f"failed: {len(out) - len(good)} {sorted({r['status'] for r in out} - {'ok'})}")
    if good:
        print(line("first words", [r["first"] for r in good if r["first"]]))
        print(line("full answer", [r["total"] for r in good]))


if __name__ == "__main__":
    asyncio.run(main())
