"""Request ID, access log, CORS, CSRF, body size and security headers, as one ASGI layer.

Written as plain ASGI so streamed answers are never buffered.
"""

import re
import time
import uuid

from fastapi import HTTPException
from starlette.datastructures import Headers, MutableHeaders

from app.core.config import get_settings
from app.core.errors import error_response
from app.core.logging import get_logger, request_id_var

log = get_logger("api.access")
_VALID_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_SECRET_PATH = re.compile(r"^(/api/auth/invite/).+")  # this link signs someone up, so it must not be in the logs
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
MAX_JSON_BYTES = 256 * 1024
MAX_UPLOAD_BYTES = 11 * 1024 * 1024


class BodyTooLarge(HTTPException):
    """An HTTPException, so FastAPI's body parser passes it on unchanged."""

    def __init__(self):
        super().__init__(413)


class PlatformMiddleware:
    def __init__(self, app):
        self.app = app
        self.settings = get_settings()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        headers = Headers(scope=scope)
        path, method = scope["path"], scope["method"]
        log_path = _SECRET_PATH.sub(r"\1***", path)
        incoming = headers.get("x-request-id", "")
        request_id = incoming if _VALID_ID.match(incoming) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started, status, sent = time.perf_counter(), 500, False
        origin = headers.get("origin")
        cors = self._cors_headers(path, origin)

        async def send_wrapper(message):
            nonlocal status, sent
            if message["type"] == "http.response.start":
                sent, status = True, message["status"]
                out = MutableHeaders(scope=message)
                out["X-Request-ID"] = request_id
                out["X-Content-Type-Options"] = "nosniff"
                out["Referrer-Policy"] = "strict-origin-when-cross-origin"
                out["X-Frame-Options"] = "DENY"
                out.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
                out.setdefault("Cache-Control", "no-store")
                if self.settings.secure_cookies:
                    out["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
                for key, value in cors.items():
                    out[key] = value
            await send(message)

        limit = MAX_UPLOAD_BYTES if headers.get("content-type", "").startswith("multipart/") else MAX_JSON_BYTES
        received = 0

        async def limited_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    raise BodyTooLarge
            return message

        try:
            if method == "OPTIONS" and origin and headers.get("access-control-request-method"):
                from starlette.responses import Response
                ok = bool(cors)
                return await Response(status_code=204 if ok else 403)(scope, receive, send_wrapper)
            declared = headers.get("content-length", "0")
            if declared.isdigit() and int(declared) > limit:
                raise BodyTooLarge
            if self._csrf_blocked(path, method, headers):
                resp = error_response(403, "csrf", "This request was blocked for your safety. Reload the page and try again.")
                return await resp(scope, receive, send_wrapper)
            await self.app(scope, limited_receive, send_wrapper)
        except BodyTooLarge:
            if not sent:
                await error_response(413, "too_large", "This file or message is too large.")(scope, receive, send_wrapper)
        except Exception:
            log.exception("unhandled error", extra={"path": log_path, "method": method})
            from app.core.observability import capture_exception
            capture_exception()
            if not sent:
                resp = error_response(500, "server_error", "Something went wrong on our side. Please try again.")
                await resp(scope, receive, send_wrapper)
        finally:
            if not path.startswith("/api/health"):
                log.info("request", extra={"method": method, "path": log_path, "status": status,
                                           "duration_ms": round((time.perf_counter() - started) * 1000, 1)})
            request_id_var.reset(token)

    def _cors_headers(self, path: str, origin: str | None) -> dict[str, str]:
        if not origin:
            return {}
        base = {"Vary": "Origin", "Access-Control-Max-Age": "600", "Access-Control-Expose-Headers": "X-Request-ID, Retry-After"}
        if path.startswith(("/api/widget/", "/api/v1/")):
            # Public by design: no cookies are accepted here; the session token is the credential.
            return base | {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, DELETE",
                           "Access-Control-Allow-Headers": "Authorization, Content-Type"}
        if origin.rstrip("/") == self.settings.app_url:
            return base | {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true",
                           "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE",
                           "Access-Control-Allow-Headers": "Content-Type, X-Requested-With"}
        return {}

    def _csrf_blocked(self, path: str, method: str, headers: Headers) -> bool:
        exempt = path.startswith(("/api/widget/", "/api/v1/", "/api/billing/webhook/"))
        return method in UNSAFE and not exempt and headers.get("x-requested-with") != "bizos"
