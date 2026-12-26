"""Error-tracking hook. Active only when SENTRY_DSN is set."""

import sentry_sdk

from app.core.config import get_settings
from app.core.logging import request_id_var


def scrub(event, _hint):
    """Keep the stack trace, drop everything that could contain personal data."""
    event.pop("user", None)
    event.pop("breadcrumbs", None)
    request = event.get("request") or {}
    event["request"] = {k: request[k] for k in ("method",) if k in request}
    for exc in (event.get("exception") or {}).get("values") or []:
        for frame in (exc.get("stacktrace") or {}).get("frames") or []:
            frame.pop("vars", None)
    event.setdefault("tags", {})["request_id"] = request_id_var.get()
    return event


def setup_error_tracking(transport=None) -> None:
    settings = get_settings()
    if settings.SENTRY_DSN:
        sentry_sdk.init(dsn=settings.SENTRY_DSN, environment=settings.ENVIRONMENT, max_request_body_size="never", before_send=scrub, transport=transport)


def capture_exception(exc: BaseException | None = None) -> None:
    if get_settings().SENTRY_DSN:
        sentry_sdk.capture_exception(exc)
