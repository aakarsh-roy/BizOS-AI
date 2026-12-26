"""Empty the end-to-end database and install the demo workspace."""

import asyncio

from app.core.config import get_settings
from app.db.client import connect, disconnect, get_client
from app.db.schema import prepare_database
from app.demo.seed import seed


async def main() -> None:
    s = get_settings()
    if s.ENVIRONMENT != "test" or "e2e" not in s.DATABASE_NAME:
        raise SystemExit("This empties the database, so it only runs with ENVIRONMENT=test and a database named *e2e*.")
    await connect()
    await get_client().drop_database(s.DATABASE_NAME)
    await prepare_database()
    await seed(history=False)
    await disconnect()


if __name__ == "__main__":
    asyncio.run(main())
