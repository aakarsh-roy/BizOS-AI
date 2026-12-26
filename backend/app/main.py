from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.responses import HTMLResponse, JSONResponse

from app.api import account, analytics, auth, chatbot, inbox, knowledge, records, v1, widget, workspace
from app.core.config import get_settings
from app.core.errors import NotFound, install_error_handlers
from app.core.logging import get_logger, setup_logging
from app.core.middleware import PlatformMiddleware
from app.core.observability import setup_error_tracking
from app.db.client import connect, disconnect, ping
from app.db.schema import prepare_database
from app.jobs.worker import Worker

settings = get_settings()
setup_logging(settings.LOG_LEVEL, settings.LOG_FORMAT)
log = get_logger("app")


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_error_tracking()
    await connect()
    await prepare_database()
    worker = Worker()
    if settings.RUN_WORKER:
        worker.start()
        # Load the answer engine and search model now, not on the first visitor's question.
        from app.ai.embeddings import get_embedder
        from app.ai.provider import get_model
        get_model()
        await get_embedder().query("warm up")
    app.state.ready = True
    log.info("started", extra={"environment": settings.ENVIRONMENT, "engine": settings.llm_mode})
    yield
    # New traffic stops first, then running jobs get time to finish.
    app.state.ready = False
    await worker.stop()
    await disconnect()
    log.info("stopped")


app = FastAPI(title=settings.BRAND_NAME, version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None,
              openapi_url=None if settings.is_production else "/api/openapi.json", redirect_slashes=False)
app.state.ready = False
install_error_handlers(app)
app.add_middleware(PlatformMiddleware)

api = APIRouter(prefix="/api")
for module in (auth, workspace, chatbot, knowledge, inbox, records, analytics, account, widget, v1):
    api.include_router(module.router)


@api.get("/health/live", tags=["health"])
async def live():
    return {"status": "ok"}


@api.get("/health/ready", tags=["health"])
async def ready():
    ok = app.state.ready and await ping()
    return JSONResponse({"status": "ok" if ok else "unavailable"}, status_code=200 if ok else 503)


app.include_router(api)


@app.get("/demo-store", include_in_schema=False)
@app.get("/demo-store/{page}", include_in_schema=False)
async def demo_store(page: str = "index"):
    """A fictional shop's website with the live widget. Exists only while a demo workspace is installed."""
    from app.db.system import demo_bot_id
    from app.demo.seed import page_names, render
    bot_id = await demo_bot_id()
    if not bot_id or page not in page_names():
        raise NotFound("This page")
    # The page plays the part of a customer's website, so it gets ordinary page rules instead of the API's.
    return HTMLResponse(render(page, bot_id), headers={"Content-Security-Policy": "default-src 'self' data:; script-src 'self' "
                        f"{settings.app_url}; style-src 'unsafe-inline'; img-src * data:; connect-src *; frame-ancestors 'none'"})
