"""Small tools for the person who runs an installation.

    python -m app.cli emails                 show stored emails (installs without SMTP)
    python -m app.cli reindex                rebuild the search index after changing EMBEDDING_PROVIDER
    python -m app.cli confirm-email ADDRESS  mark an address as confirmed
    python -m app.cli reset-password ADDRESS print a one-time link to choose a new password
"""

import argparse
import asyncio
from datetime import timedelta

from app.core.config import get_settings
from app.core.logging import setup_logging
from app.core.security import digest, new_secret
from app.db import system
from app.db.client import connect, disconnect
from app.db.schema import prepare_database


async def run(args: argparse.Namespace) -> int:
    if args.command == "emails":
        for mail in reversed(await system.recent_emails(args.address, 20)):
            print(f"── {mail['created_at']:%Y-%m-%d %H:%M} to {mail['to']} ({mail['status']})\n{mail['subject']}\n\n{mail.get('text') or '(sent by SMTP, text not kept)'}\n")
        return 0
    if args.command == "reindex":
        sources = await system.all_source_ids()
        for source_id, workspace_id in sources:
            await system.enqueue_job("ingest", workspace_id, {"source_id": source_id}, key=f"ingest:{source_id}")
        print(f"{len(sources)} items queued. The running app processes them in the background.")
        return 0
    user = await system.user_by_email(args.address)
    if not user:
        print("No account uses this address.")
        return 1
    if args.command == "confirm-email":
        await system.update_user(user["_id"], {"email_verified": True})
        print("Confirmed.")
    else:
        token = new_secret()
        await system.save_link("reset", digest(token), {"user_id": str(user["_id"])}, timedelta(hours=1))
        print(f"{get_settings().app_url}/reset-password?token={token}\nThe link works once, for one hour.")
    return 0


async def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("emails").add_argument("address", nargs="?")
    commands.add_parser("reindex")
    commands.add_parser("confirm-email").add_argument("address")
    commands.add_parser("reset-password").add_argument("address")
    args = parser.parse_args()
    setup_logging("WARNING", "text")
    await connect()
    try:
        await prepare_database()
        return await run(args)
    finally:
        await disconnect()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
