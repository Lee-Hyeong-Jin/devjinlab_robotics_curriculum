"""Request id, access log, and last-resort 500 as one pure ASGI middleware."""

from __future__ import annotations

import logging
import re
import time
import uuid
from urllib.parse import parse_qsl

from fastapi import HTTPException
from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from robotics_curriculum.api.log import LOGGER_NAME, lang_var, request_id_var
from robotics_curriculum.api.problems import problem_response
from robotics_curriculum.i18n import SERVICE_DEFAULT_LANG, Lang, resolve_lang

REQUEST_ID_HEADER = "X-Request-ID"
# Three 2 MiB attachments use up to 8 MiB after base64; leave room for JSON and text.
API_BODY_LIMIT = 9 * 1024 * 1024
_VALID_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")

logger = logging.getLogger(LOGGER_NAME)


def _request_id(scope: Scope) -> str:
    """The caller's ``X-Request-ID`` if it is a safe token, else a new UUID4 hex."""
    incoming = Headers(scope=scope).get(REQUEST_ID_HEADER)
    if incoming and _VALID_ID.match(incoming):
        return incoming
    return uuid.uuid4().hex


def _lang_query(scope: Scope) -> str | None:
    """``?lang=en`` on the request, which wins over ``Accept-Language``.

    A caching client (the web front-end) needs the language in the URL: its data cache is
    keyed by URL, so two readers in two languages would otherwise share one cached body.
    """
    raw = scope.get("query_string") or b""
    query = raw.decode("latin-1") if isinstance(raw, bytes) else str(raw)
    for key, value in parse_qsl(query, keep_blank_values=False):
        if key == "lang":
            return str(value)
    return None


class RequestContextMiddleware:
    """Sets :data:`request_id_var`, echoes ``X-Request-ID``, logs one line per request.

    An exception that escapes the app is logged and answered with a 500 problem+json
    (when the response has not started yet), so even crashes carry the request id.
    """

    def __init__(self, app: ASGIApp, default_lang: Lang = SERVICE_DEFAULT_LANG) -> None:
        self.app = app
        self.default_lang: Lang = default_lang
        """Language of a request that names none (``Settings.default_lang``)."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request_id = _request_id(scope)
        token = request_id_var.set(request_id)
        accept_language = Headers(scope=scope).get("accept-language")
        lang_token = lang_var.set(
            resolve_lang(
                _lang_query(scope), accept_language=accept_language, default=self.default_lang
            )
        )
        status = 500
        started = False
        begin = time.perf_counter()

        async def send_with_id(message: Message) -> None:
            nonlocal status, started
            if message["type"] == "http.response.start":
                started = True
                status = message["status"]
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        body_size = 0

        async def receive_bounded() -> Message:
            nonlocal body_size
            message = await receive()
            if message["type"] == "http.request":
                body_size += len(message.get("body", b""))
                if body_size > API_BODY_LIMIT:
                    raise HTTPException(413, "request body too large")
            return message

        try:
            await self.app(scope, receive_bounded, send_with_id)
        except Exception:
            logger.exception("unhandled error")
            if started:
                raise
            response = problem_response(500, "internal server error", instance=scope["path"])
            await response(scope, receive, send_with_id)
        finally:
            logger.info(
                "request",
                extra={
                    "method": scope["method"],
                    "path": scope["path"],
                    "status": status,
                    "duration_ms": round((time.perf_counter() - begin) * 1000, 2),
                },
            )
            request_id_var.reset(token)
            lang_var.reset(lang_token)


_DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")
# The API serves JSON only: nothing may be framed, scripted or embedded.
_API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
_DOCS_CSP = (
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: "
    "https://fastapi.tiangolo.com; frame-ancestors 'none'"
)
_NO_STORE_PREFIXES = (
    "/api/v1/auth",
    "/api/v1/me",
    "/api/v1/admin",
    "/api/v1/progress",
    "/api/v1/quiz",
    "/api/v1/review",
    "/api/v1/reports",
    "/api/v1/roadmap",
    "/api/v1/community/",
    "/api/v1/discussion/",
)


class SecurityHeadersMiddleware:
    """CSP, nosniff, no framing, no referrer, locked-down features, HSTS in server mode,
    and ``Cache-Control: no-store`` on account and discussion endpoints (ASVS V14.4, AC-AUTH.8)."""

    def __init__(self, app: ASGIApp, *, hsts: bool = False) -> None:
        self.app = app
        self.hsts = hsts

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path: str = scope["path"]

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                docs = path.startswith(_DOCS_PATHS)
                headers.setdefault("Content-Security-Policy", _DOCS_CSP if docs else _API_CSP)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "no-referrer")
                headers.setdefault(
                    "Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"
                )
                headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
                if self.hsts:
                    headers.setdefault(
                        "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
                    )
                if (
                    path.rstrip("/") == "/metrics"
                    or path.startswith(_NO_STORE_PREFIXES)
                    or (
                        path.startswith("/api/v1/lessons/")
                        and path.rstrip("/").endswith("/comments")
                    )
                ):
                    headers["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_with_headers)
