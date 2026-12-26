"""One error shape for the whole API, with messages a shop owner can act on."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.logging import get_logger, request_id_var

log = get_logger("api.errors")


class ApiError(Exception):
    status = 400
    code = "bad_request"

    def __init__(self, message: str, *, code: str | None = None, status: int | None = None,
                 fields: dict[str, str] | None = None, headers: dict[str, str] | None = None):
        super().__init__(message)
        self.message = message
        self.code = code or self.code
        self.status = status or self.status
        self.fields = fields
        self.headers = headers


class NotFound(ApiError):
    status, code = 404, "not_found"

    def __init__(self, what: str = "This item"):
        super().__init__(f"{what} could not be found.")


class Forbidden(ApiError):
    status, code = 403, "forbidden"

    def __init__(self, message: str = "You do not have permission to do this.", **kw):
        super().__init__(message, **kw)


class Conflict(ApiError):
    status, code = 409, "conflict"


class TooManyRequests(ApiError):
    status, code = 429, "too_many_requests"

    def __init__(self, retry_after: int, message: str = "Too many attempts. Please wait a moment and try again."):
        super().__init__(message, headers={"Retry-After": str(retry_after)})


class LimitReached(ApiError):
    status, code = 402, "limit_reached"


def error_response(status: int, code: str, message: str, fields=None, headers=None) -> JSONResponse:
    return JSONResponse(
        {"error": {"code": code, "message": message, "fields": fields}, "request_id": request_id_var.get()},
        status_code=status, headers=headers,
    )


_FRIENDLY = {
    "missing": "This is required.",
    "string_too_short": "This is too short.",
    "string_too_long": "This is too long.",
    "value_error.email": "Enter a valid email address.",
}


def _field_message(err: dict) -> str:
    kind = err.get("type", "")
    ctx = err.get("ctx") or {}
    if kind == "string_too_short" and ctx.get("min_length", 0) > 1:
        return f"Use at least {ctx['min_length']} characters."
    if kind == "string_too_short":
        return "This is required."
    if kind == "string_too_long":
        return f"Use at most {ctx['max_length']} characters."
    if kind == "value_error":
        text = str(ctx.get("error") or err.get("msg", ""))
        return "Enter a valid email address." if "email" in text else text
    return _FRIENDLY.get(kind, "This value is not valid.")


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api(_: Request, exc: ApiError):
        return error_response(exc.status, exc.code, exc.message, exc.fields, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(p) for p in err["loc"] if p not in ("body", "query", "path")]
            fields.setdefault(".".join(loc) or "body", _field_message(err))
        return error_response(422, "invalid_input", "Please check the highlighted fields.", fields)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        names = {404: ("not_found", "This page or item could not be found."),
                 405: ("method_not_allowed", "This action is not supported."),
                 413: ("too_large", "This file or message is too large.")}
        code, message = names.get(exc.status_code, ("error", str(exc.detail)))
        return error_response(exc.status_code, code, message, headers=exc.headers)
