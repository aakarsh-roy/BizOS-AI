"""Create or refresh the demo workspace. Safe to run again: it only ever touches the workspace marked as demo.

    python -m app.demo.seed            create if missing
    python -m app.demo.seed --reset    rebuild it from scratch
"""

import argparse
import asyncio
import random
import re
import secrets
from datetime import timedelta

from app.core.config import get_settings
from app.core.logging import get_logger, setup_logging
from app.core.security import hash_password
from app.db import system
from app.db.client import connect, disconnect
from app.db.schema import prepare_database
from app.db.tenant import TenantDB, now
from app.demo import NAME, PAGES
from app.knowledge.extract import Extracted, extract_html

log = get_logger("demo")
OWNER, AGENT = "demo@example.com", "ravi@example.com"
ANSWERS = [
    ("Do you buy old bikes?", "Yes. Bring your old bike to the shop and we will offer an exchange price towards a new one. We accept bikes up to 6 years old."),
    ("Do you give a discount to students?", "Students get 5% off all new bikes with a valid college ID. It cannot be combined with other offers."),
    ("Can I get my bike insured?", "We do not sell insurance ourselves. We give you a proper invoice with the frame number, which insurers ask for."),
]
POLICY = """Corporate and bulk orders

Companies, schools and housing societies can order 5 or more bikes with a bulk discount. The discount is 8% for 5 to 9 bikes and 12% for 10 or more bikes.

Payment terms

Bulk orders need a 30% advance. The rest is due on delivery. We issue GST invoices.

Service contracts

A yearly service contract for company bikes costs ₹1,200 per bike and includes two basic services at your site.
"""


def page_html(name: str) -> tuple[str, str, str]:
    raw = (PAGES / f"{name}.html").read_text("utf-8")
    title, description = re.match(r"<!-- (.*?) \| (.*?) -->", raw).groups()
    return title, description, raw.split("-->", 1)[1]


def render(name: str, bot_id: str | None = None) -> str:
    title, description, content = page_html(name)
    widget = f'<script src="{get_settings().app_url}/widget.js" data-bot="{bot_id}" async></script>' if bot_id else ""
    layout = (PAGES / "_layout.html").read_text("utf-8")
    for key, value in {"title": f"{title} - {NAME}", "description": description, "content": content, "widget": widget}.items():
        layout = layout.replace("{{" + key + "}}", value)
    return layout


def page_names() -> list[str]:
    return ["index", *sorted(p.stem for p in PAGES.glob("[a-z]*.html") if p.stem != "index")]


def website_docs() -> list[tuple[str, Extracted]]:
    out = []
    for name in page_names():
        url = f"{get_settings().app_url}/demo-store" + ("" if name == "index" else f"/{name}")
        out.append((url, extract_html(render(name), url)[0]))
    return out


async def add_knowledge(db: TenantDB) -> None:
    """The same ingestion as real customers use, except that the pages are read from disk instead of over the network."""
    from app.knowledge import ingest
    base = {"status": "queued", "error": None, "progress": None, "section_count": 0, "page_count": 0, "resync": "off", "next_sync_at": None, "created_at": now()}
    site = f"{get_settings().app_url}/demo-store"
    website = await db.sources.insert({**base, "type": "website", "title": site.split("://")[1], "url": site, "max_pages": 20})
    original = ingest._read

    async def from_disk(db_, src):
        return website_docs() if src["_id"] == website else await original(db_, src)

    ingest._read = from_disk
    try:
        await ingest.process_source(db, str(website), True)
        file_id = await db.save_file(POLICY.encode(), "Corporate orders.txt", "text/plain", "knowledge")
        policy = await db.sources.insert({**base, "type": "file", "title": "Corporate orders.txt", "file_id": file_id, "size_bytes": len(POLICY.encode()), "created_at": now()})
        await ingest.process_source(db, str(policy), True)
        for q, a in ANSWERS:
            sid = await db.sources.insert({**base, "type": "answer", "title": q, "question": q, "answer": a, "created_at": now()})
            await ingest.process_source(db, str(sid), True)
    finally:
        ingest._read = original


async def create_workspace(owner: dict, name: str = NAME, demo: bool = True) -> TenantDB:
    from app.services.bot import defaults
    t = now()
    workspace_id = await system.create_workspace({
        "name": name, "website": f"{get_settings().app_url}/demo-store", "industry": "Retail", "timezone": "Asia/Kolkata", "owner_id": str(owner["_id"]),
        "plan": get_settings().default_plan if get_settings().BILLING_PROVIDER == "disabled" else "growth", "kb_version": 0, "is_demo": demo,
        "setup": {"customized": True}, "created_at": t - timedelta(days=45), "updated_at": t})
    await system.claim_workspace_slot(owner["_id"], workspace_id)
    db = TenantDB(workspace_id)
    bot: dict = defaults(name) | {"name": "Sahyadri Assistant", "welcome_message": "Namaste! Ask me about bikes, repairs, rentals or delivery.",
                            "suggested_questions": ["What does a basic service cost?", "Do you deliver to Mumbai?", "Which bike is good for hills?", "I want to talk to someone"],
                            "instructions": "If someone asks which bike to choose, ask about their height and where they will ride."}
    bot["appearance"] = bot["appearance"] | {"color": "#1f4fa3"}
    await db.chatbots.insert({**bot, "public_id": secrets.token_urlsafe(12), "created_at": t, "updated_at": t})
    return db


async def _user(name: str, email: str, password: str) -> dict:
    t = now()
    existing = await system.user_by_email(email)
    if existing:
        return existing
    return await system.create_user({"name": name, "email": email, "password_hash": await hash_password(password), "role": None, "company_id": None, "is_active": True,
                                     "email_verified": True, "created_at": t, "updated_at": t})


async def add_history(db: TenantDB, agent: dict) -> None:
    """Sample chats of the last 30 days. Bot answers are produced by the real answer engine, never written by hand."""
    from app.ai.basic import BasicModel
    from app.ai.provider import get_model, set_model
    from app.jobs.worker import drain
    from app.services.bot import get_bot
    from app.services.chat import add_message, open_conversation, reply_stream
    rng = random.Random(7)  # noqa: S311
    bot = await get_bot(db)
    people = [("Asha Kulkarni", "asha.k@example.com", "I am interested in buying the Mula Hybrid 21 for my office commute"),
              ("Rohan Deshmukh", "rohan.d@example.com", "I want to buy 12 bikes for our housing society, can I get a quote?"),
              ("Fatima Shaikh", "fatima.s@example.com", "I am interested in the Chhota 16 for my son's birthday next week"),
              ("Vikram Rao", "vikram.r@example.com", "Please contact me about the Vega E-City on EMI"),
              ("Neha Patil", "neha.p@example.com", "I want to book rentals for a group of 15 on Saturday"),
              ("Joseph Dsouza", "joseph.d@example.com", "Contact me when the Tamhini Trail is back in size L"),
              ("Kavya Iyer", "kavya.i@example.com", "I am interested in a yearly service contract for our office bikes")]
    problems = [("omar.f@example.com", "The gears on my new Mula Hybrid keep slipping since yesterday"), ("ritu.s@example.com", "My rental deposit has not come back yet, it has been 5 days"),
                ("imran.k@example.com", "The brake lever arrived broken in the box"), ("divya.n@example.com", "I was charged twice for the full service on my card"),
                ("sameer.j@example.com", "The pickup person did not come on Tuesday morning")]
    common = ["What does a basic service cost?", "What are your opening hours?", "How long does a puncture repair take?", "Is EMI available?", "Dukaan kab khulti hai?", "How much is the Tamhini Trail?",
              "Can I return a helmet?", "What is the deposit for renting a mountain bike?"]
    rare = ["Do you repair bikes from other brands?", "Is there car parking?", "What is the warranty on the frame?", "How long does the battery take to charge?", "Which size do I need if I am 170 cm tall?",
            "Do you give a discount to students?", "What is your phone number?", "How much is the Vega E-City?", "Do you buy old bikes?", "When is the Sunday beginner ride?", "Can I pay with UPI?",
            "How much is a weekend rental?", "Do you collect the bike from home for repair?"]
    unknown = ["Do you sell tricycles for adults?", "Do you have a loyalty card?", "Do you ship bikes to Bangalore?", "Do you sell cycling shoes?", "Can you repaint my frame?", "Do you sell gift vouchers?"]
    scripts: list[list[str]] = [[q] for q in common for _ in range(rng.randint(4, 8))] + [[q] for q in rare for _ in range(rng.randint(1, 3))]
    scripts += [[q] for q in unknown for _ in range(rng.randint(1, 5))]
    scripts += [[rng.choice(common), rng.choice(rare)] for _ in range(22)]
    scripts += [["How much is the Mula Hybrid 21?", wish, f"My name is {name}, email {email}"] for name, email, wish in people]
    scripts += [["I want to raise a complaint", f"{problem}. {email}"] for email, problem in problems]
    scripts += [["Can I talk to a person please?"], ["Do you deliver to Goa?", "I want to talk to someone"]]
    rng.shuffle(scripts)
    live = get_model()
    set_model(BasicModel())
    try:
        for i, script in enumerate(scripts):
            day = rng.choices(range(1, 30), weights=[30 - d * 0.5 for d in range(1, 30)])[0]
            started = (now() - timedelta(days=day)).replace(hour=rng.choice([4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 15, 16]), minute=rng.randint(0, 59))
            vid = f"v_demo{i:03d}"
            await db.visitors.insert({"visitor_id": vid, "created_at": started, "last_seen_at": started})
            conv = await open_conversation(db, None, visitor_id=vid, channel="widget", first_message=script[0], page_url=f"{get_settings().app_url}/demo-store")
            for text in script:
                async for _ in reply_stream(db, bot, conv, text):
                    pass
                conv = await db.conversations.get(str(conv["_id"]))
            await _backdate(db, str(conv["_id"]), started, rng)
        waiting = await db.conversations.find({"status": "waiting"}).to_list()
        for conv in waiting[1:]:
            await db.conversations.update_one({"_id": conv["_id"]}, {"$set": {"status": "human", "assignee_id": str(agent["_id"]), "unread": False}})
            await add_message(db, conv, "agent", "Hi, Ravi here from the shop. We cannot send bikes to Goa yet, but you can collect one from us in Pune. Shall I keep one ready?", author=agent["name"])
        for status, lead in zip(["contacted", "qualified", "won", "new", "contacted"], await db.leads.find({}).limit(5).to_list(), strict=False):
            await db.leads.update_one({"_id": lead["_id"]}, {"$set": {"status": status}})
        for status, ticket in zip(["resolved", "in_progress", "open"], await db.tickets.find({}).limit(3).to_list(), strict=False):
            await db.tickets.update_one({"_id": ticket["_id"]}, {"$set": {"status": status, "assigned_to": str(agent["_id"])}})
        await drain()
        # The questions were asked with their chats, not all at the moment of seeding.
        for gap in await db.gaps.find({}).to_list():
            asked = await db.messages.find({"role": "visitor", "text": {"$in": gap["examples"]}}).sort("created_at", -1).limit(1).to_list()
            if asked:
                await db.gaps.update_one({"_id": gap["_id"]}, {"$set": {"last_asked_at": asked[0]["created_at"]}})
    finally:
        set_model(live)


async def _backdate(db: TenantDB, conv_id: str, started, rng: random.Random) -> None:
    from app.db.tenant import parse_id
    t = started
    async for m in db.messages.find({"conversation_id": conv_id}).sort("created_at", 1):
        change = {"created_at": t}
        if m["role"] == "bot" and m.get("answered") and rng.random() < 0.3:
            change["feedback"] = "up" if rng.random() < 0.85 else "down"
        await db.messages.update_one({"_id": m["_id"]}, {"$set": change})
        t += timedelta(seconds=rng.randint(4, 50))
    await db.conversations.update_one({"_id": parse_id(conv_id)}, {"$set": {"created_at": started, "updated_at": t}})
    for col in (db.tickets, db.leads):
        await col.update_many({"conversation_id": conv_id}, {"$set": {"created_at": t, "updated_at": t}})


async def seed(reset: bool = False, history: bool = True, password: str | None = None) -> None:
    existing = await system.demo_workspace_id()
    if existing and not reset:
        log.info("demo workspace already exists")
        return
    if existing:
        await TenantDB(existing).destroy()
    password = password or ("demo-password-1" if not get_settings().is_production else secrets.token_urlsafe(12))
    owner, agent = await _user("Meera Joshi", OWNER, password), await _user("Ravi Pawar", AGENT, password)
    for u in (owner, agent):
        await system.update_user(u["_id"], {"password_hash": await hash_password(password)})
    db = await create_workspace(owner)
    # Demo addresses do not exist, so nothing is emailed for this workspace.
    await db.update_workspace({"$set": {"notifications": {"on_lead": False, "on_ticket": False, "on_handoff": False, "weekly": False, "recipients": []}}})
    await system.update_user(agent["_id"], {"company_id": db.workspace_id, "role": "agent", "joined_at": now()})
    await add_knowledge(db)
    if history:
        await add_history(db, agent)
    print(f"\nDemo workspace ready.\n  Sign in:  {get_settings().app_url}/login\n  Email:    {OWNER}\n  Password: {password}\n  Website:  {get_settings().app_url}/demo-store\n")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true")
    parser.add_argument("--password")
    args = parser.parse_args()
    setup_logging("WARNING", "text")
    await connect()
    try:
        await prepare_database()
        await seed(reset=args.reset, password=args.password)
    finally:
        await disconnect()


if __name__ == "__main__":
    asyncio.run(main())
