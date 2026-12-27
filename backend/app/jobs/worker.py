"""Background jobs with leases and retries. Runs inside the API by default, or alone: python -m app.jobs.worker"""

import asyncio
import signal
from datetime import timedelta

from app.core.config import get_settings
from app.core.logging import get_logger, request_id_var
from app.core.observability import capture_exception
from app.db import system
from app.db.tenant import TenantDB, now
from app.jobs.queue import Permanent
from app.services.plans import plan_of

log = get_logger("jobs")
LEASE = 120
BACKOFF = [10, 60, 300, 1800, 7200]
ATTEMPTS = {"ingest": 3, "email": 5, "webhook": 6, "knowledge_gap": 2, "retention": 2}


async def _run(job: dict, last_attempt: bool) -> None:
    kind, p = job["kind"], job["payload"]
    if kind == "email":
        from app.services.email import send_email
        await send_email(p)
        return
    db = TenantDB(job["company_id"])
    if kind == "ingest":
        from app.knowledge.ingest import process_source
        await process_source(db, p["source_id"], last_attempt)
    elif kind == "webhook":
        from app.services.events import deliver
        await deliver(db, p["delivery_id"])
    elif kind == "knowledge_gap":
        from app.services.gaps import record_gap
        await record_gap(db, p["question"], p["query"], p.get("conversation_id"))
    elif kind == "weekly_email":
        from app.services.reports import send_weekly_email
        await send_weekly_email(db, p["monday"])
    elif kind == "retention":
        from app.services.privacy import apply_retention
        removed = await apply_retention(db, p["days"])
        if removed:
            log.info("retention applied", extra={"workspace_id": db.workspace_id, "removed": removed})
    else:
        raise Permanent(f"unknown job {kind}")


async def run_job(job: dict) -> bool:
    limit = ATTEMPTS.get(job["kind"], 3)
    last = job["attempts"] >= limit
    token = request_id_var.set(f"job-{job['_id']}")

    async def heartbeat():
        while True:
            await asyncio.sleep(LEASE / 3)
            try:
                await system.extend_job(job, LEASE)
            except Exception:  # a short database problem must not end the heartbeat, or a second worker starts the job
                log.warning("job lease not extended", exc_info=True)

    beat = asyncio.create_task(heartbeat())
    try:
        if job["attempts"] > limit:
            raise Permanent("The job stopped unexpectedly too many times.")
        await _run(job, last)
        await system.finish_job(job, {"status": "done", "error": None})
        return True
    except asyncio.CancelledError:
        await asyncio.shield(system.requeue_job(job, {"run_at": now(), "attempts": job["attempts"] - 1}))
        raise
    except Exception as exc:
        permanent = isinstance(exc, Permanent) or last or type(exc).__name__ == "NotFound"
        error = f"{type(exc).__name__}: {exc}"[:500]
        if permanent:
            await system.finish_job(job, {"status": "failed", "error": error})
        else:
            await system.requeue_job(job, {"error": error, "run_at": now() + timedelta(seconds=BACKOFF[min(job["attempts"] - 1, len(BACKOFF) - 1)])})
        log.warning("job failed", extra={"kind": job["kind"], "attempt": job["attempts"], "will_retry": not permanent, "reason": str(exc)[:300]})
        if last and not isinstance(exc, Permanent):
            capture_exception(exc)
        return False
    finally:
        beat.cancel()
        request_id_var.reset(token)


async def schedule_due_work() -> None:
    for src in await system.due_resyncs():
        db = TenantDB(src["company_id"])
        if not plan_of(await db.workspace()).resync:
            await db.sources.update_one({"_id": src["_id"]}, {"$set": {"resync": "off", "next_sync_at": None}})
            continue
        await system.enqueue_job("ingest", src["company_id"], {"source_id": str(src["_id"])}, key=f"ingest:{src['_id']}")
    if await system.take_turn("weekly_email", 900):
        from app.services.reports import schedule_weekly_emails
        await schedule_weekly_emails()
    if await system.take_turn("retention", 86400):
        for ws in await system.workspaces_with_retention():
            await system.enqueue_job("retention", str(ws["_id"]), {"days": ws["retention_days"]}, key=f"retention:{ws['_id']}")


class Worker:
    def __init__(self) -> None:
        self.stopping = asyncio.Event()
        self.tasks: list[asyncio.Task] = []

    def start(self) -> None:
        self.tasks = [asyncio.create_task(self._loop()) for _ in range(get_settings().WORKER_CONCURRENCY)]
        # Imports take minutes. One extra loop only sends email, so sign-in links never wait behind them.
        self.tasks.append(asyncio.create_task(self._loop("email")))
        self.tasks.append(asyncio.create_task(self._scheduler()))

    async def _wait(self, seconds: float) -> None:
        try:
            await asyncio.wait_for(self.stopping.wait(), seconds)
        except TimeoutError:
            pass

    async def _loop(self, kind: str | None = None) -> None:
        while not self.stopping.is_set():
            try:
                job = await system.claim_job(LEASE, kind)
                if job:
                    await run_job(job)
                else:
                    await self._wait(1)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("worker error")
                await self._wait(5)

    async def _scheduler(self) -> None:
        while not self.stopping.is_set():
            try:
                await schedule_due_work()
            except Exception:
                log.exception("scheduler error")
            await self._wait(60)

    async def stop(self, grace: float = 20) -> None:
        """Let running jobs finish; anything still running goes back to the queue."""
        self.stopping.set()
        if self.tasks:
            _, pending = await asyncio.wait(self.tasks, timeout=grace)
            for t in pending:
                t.cancel()
            await asyncio.gather(*pending, return_exceptions=True)


async def drain(max_jobs: int = 200) -> int:
    """Run everything that is due now. Used by the seed script and tests."""
    n = 0
    while n < max_jobs and (job := await system.claim_job(LEASE)):
        await run_job(job)
        n += 1
    return n


async def main() -> None:
    from app.core.logging import setup_logging
    from app.core.observability import setup_error_tracking
    from app.db.client import connect, disconnect
    from app.db.schema import prepare_database
    s = get_settings()
    setup_logging(s.LOG_LEVEL, s.LOG_FORMAT)
    setup_error_tracking()
    await connect()
    await prepare_database()
    worker = Worker()
    worker.start()
    log.info("worker started")
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, worker.stopping.set)
    await worker.stopping.wait()
    await worker.stop()
    await disconnect()


if __name__ == "__main__":
    asyncio.run(main())
