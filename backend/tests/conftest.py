import json
import os

os.environ.update({
    "ENVIRONMENT": "test", "DATABASE_NAME": os.environ.get("TEST_DATABASE_NAME", "bizos_test"), "EMBEDDING_PROVIDER": "hash", "LLM_PROVIDER": "basic", "RUN_WORKER": "false",
    "CRAWLER_ALLOW_PRIVATE": "true", "FRONTEND_URL": "http://app.test", "LOG_LEVEL": "ERROR", "BILLING_PROVIDER": "disabled", "SMTP_HOST": "",
    "SUPERADMIN_EMAILS": "operator@example.com", "WIDGET_IP_PER_MINUTE": "1000", "WIDGET_SESSIONS_IP_PER_MINUTE": "1000", "WIDGET_VISITOR_PER_MINUTE": "1000",
})
os.environ.setdefault("MONGODB_URI", "mongodb://127.0.0.1:27017/?directConnection=true")

import httpx
import pytest

from app.db.client import connect, disconnect, get_database
from app.db.schema import prepare_database
from app.jobs.worker import drain
from app.main import app

HEADERS = {"X-Requested-With": "bizos"}
PASSWORD = "correct-horse-1"


@pytest.fixture(scope="session", autouse=True)
async def database():
    await connect()
    await get_database().client.drop_database(get_database().name)
    await prepare_database()
    app.state.ready = True
    yield
    await get_database().client.drop_database(get_database().name)
    await disconnect()


@pytest.fixture(autouse=True)
async def clean_limits():
    await get_database().rate_limits.delete_many({})


def new_client(**kw) -> httpx.AsyncClient:
    kw.setdefault("headers", HEADERS)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url="http://app.test", **kw)


@pytest.fixture
async def client():
    async with new_client() as c:
        yield c


class Person:
    """A signed-in user with helpers."""

    def __init__(self, client: httpx.AsyncClient, email: str):
        self.http, self.email = client, email
        for verb in ("get", "post", "put", "patch", "delete"):
            setattr(self, verb, getattr(client, verb))

    async def bot_id(self) -> str:
        return (await self.get("/api/chatbot")).json()["chatbot"]["public_id"]

    async def teach(self, question: str, answer: str) -> dict:
        r = await self.post("/api/knowledge/answers", json={"question": question, "answer": answer})
        assert r.status_code == 201, r.text
        await drain()
        return r.json()["source"]


_n = 0


async def sign_up(name="Asha", workspace: str | None = "Asha's Shop", email: str | None = None) -> Person:
    global _n
    _n += 1
    email = email or f"user{_n}@example.com"
    c = new_client()
    r = await c.post("/api/auth/register", json={"name": name, "email": email, "password": PASSWORD})
    assert r.status_code == 201, r.text
    p = Person(c, email)
    if workspace:
        r = await c.post("/api/workspace", json={"name": workspace})
        assert r.status_code == 201, r.text
        p.workspace_id = r.json()["workspace"]["id"]
    return p


@pytest.fixture
async def alice():
    return await sign_up("Alice", "Alice Bakery")


@pytest.fixture
async def bob():
    return await sign_up("Bob", "Bob Garage")


async def add_member(owner: Person, role: str) -> Person:
    global _n
    _n += 1
    email = f"member{_n}@example.com"
    url = (await owner.post("/api/team/invites", json={"email": email, "role": role})).json()["invite_url"]
    c = new_client()
    r = await c.post("/api/auth/accept-invite", json={"token": url.split("token=")[1], "name": role.title(), "password": PASSWORD})
    assert r.status_code == 200, r.text
    return Person(c, email)


def events(text: str) -> list[dict]:
    return [json.loads(line[6:]) for line in text.split("\n") if line.startswith("data: ")]


def answer(evts: list[dict]) -> str:
    return "".join(e["text"] for e in evts if e["type"] == "delta")


class Visitor:
    def __init__(self, bot_id: str, origin: str = "https://shop.example"):
        self.http, self.bot_id, self.origin = new_client(headers={"Origin": origin}), bot_id, origin
        self.conversation_id: str | None = None
        self.n = 0

    async def start(self, **kw) -> dict:
        r = await self.http.post("/api/widget/session", json={"bot_id": self.bot_id, **kw})
        assert r.status_code == 200, r.text
        self.session = r.json()
        self.http.headers["Authorization"] = f"Bearer {self.session['token']}"
        return self.session

    async def say(self, text: str, **kw) -> list[dict]:
        self.n += 1
        body = {"message": text, "client_id": f"client-{self.n:04d}", "conversation_id": self.conversation_id} | kw
        r = await self.http.post("/api/widget/chat", json=body)
        assert r.status_code == 200, r.text
        out = events(r.text)
        self.conversation_id = out[0].get("conversation_id", self.conversation_id)
        return out


async def visit(owner: Person, **kw) -> Visitor:
    v = Visitor(await owner.bot_id(), **kw)
    await v.start()
    return v
