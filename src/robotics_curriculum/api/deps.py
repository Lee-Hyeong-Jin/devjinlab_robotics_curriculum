"""Dependencies: content index, per-request progress service, current user.

The content is loaded once (at app creation) through the core loader. Each progress
request opens its own store connection, so the server holds no per-user state and an
SQLite connection never crosses threads.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, HTTPException, Request

from robotics_curriculum.api.clientip import client_address
from robotics_curriculum.api.log import lang_var, request_id_var
from robotics_curriculum.api.settings import Settings
from robotics_curriculum.auth.models import Role, Scope, User
from robotics_curriculum.auth.oidc import OidcClient
from robotics_curriculum.auth.service import AuthService, Context, Principal
from robotics_curriculum.content import Course, Lesson, Module
from robotics_curriculum.ops.recorder import Recorder
from robotics_curriculum.ops.system import CpuSampler
from robotics_curriculum.progress import (
    DEFAULT_USER,
    ProgressError,
    ProgressService,
    ProgressStore,
)
from robotics_curriculum.progress.factory import open_store


@dataclass(frozen=True, slots=True)
class LessonEntry:
    course: Course
    module: Module
    lesson: Lesson


@dataclass(frozen=True, slots=True)
class ModuleEntry:
    course: Course
    module: Module


@dataclass(slots=True)
class ContentIndex:
    """Id lookups over the loaded courses.

    Raises :class:`ProgressError` when a lesson id repeats across courses, the same rule
    :class:`ProgressService` enforces (progress rows are keyed by lesson id).
    """

    courses: list[Course]
    _courses: dict[str, Course] = field(init=False, default_factory=dict)
    _modules: dict[str, ModuleEntry] = field(init=False, default_factory=dict)
    _lessons: dict[str, LessonEntry] = field(init=False, default_factory=dict)

    def __post_init__(self) -> None:
        for course in self.courses:
            self._courses.setdefault(course.id, course)
            for module in course.modules:
                self._modules.setdefault(module.id, ModuleEntry(course, module))
                for lesson in module.lessons:
                    if lesson.id in self._lessons:
                        other = self._lessons[lesson.id].course.id
                        raise ProgressError(
                            f"lesson id '{lesson.id}' appears in courses '{other}' and "
                            f"'{course.id}'; progress needs globally unique lesson ids"
                        )
                    self._lessons[lesson.id] = LessonEntry(course, module, lesson)

    @property
    def lesson_count(self) -> int:
        return len(self._lessons)

    def course(self, course_id: str) -> Course:
        try:
            return self._courses[course_id]
        except KeyError:
            raise HTTPException(404, f"unknown course '{course_id}'") from None

    def module(self, module_id: str) -> ModuleEntry:
        try:
            return self._modules[module_id]
        except KeyError:
            raise HTTPException(404, f"unknown module '{module_id}'") from None

    def lesson(self, lesson_id: str) -> LessonEntry:
        try:
            return self._lessons[lesson_id]
        except KeyError:
            raise HTTPException(404, f"unknown lesson '{lesson_id}'") from None


@dataclass(slots=True)
class AppState:
    """What :func:`~robotics_curriculum.api.app.create_app` keeps on ``app.state.rc``."""

    settings: Settings
    clock: Callable[[], datetime]
    index: ContentIndex | None = None
    load_error: str | None = None
    auth: AuthService | None = None
    oidc: dict[str, OidcClient] = field(default_factory=dict)
    flow_key: bytes = b""
    ops: Recorder | None = None
    """Monitoring recorder (server mode only, ADR 0017)."""
    cpu: CpuSampler = field(default_factory=CpuSampler)
    visit_key: bytes = b""
    """Secret the daily visitor-hash salt is derived from."""
    started_at: datetime | None = None

    def local_now(self) -> datetime:
        """The current time in the service's zone (``RC_TIMEZONE``).

        ``clock()`` is an instant and is what gets stored. Anything that asks "which day is
        it" — today's visits, this week's report, a streak — has to ask in the zone the
        service is read in, or the day turns over at nine in the morning in Korea.
        """
        return self.clock().astimezone(self.settings.timezone)


def get_state(request: Request) -> AppState:
    state = request.app.state.rc
    assert isinstance(state, AppState)
    return state


State = Annotated[AppState, Depends(get_state)]


def get_index(state: State) -> ContentIndex:
    """The content index, or 503 when the curriculum failed to load."""
    if state.index is None:
        # The load error (with paths) is in the server log only (SRV-05).
        raise HTTPException(503, "curriculum failed to load (see server log)")
    return state.index


# -- authentication ------------------------------------------------------------------------

SESSION_COOKIE = "sid"
CSRF_COOKIE = "csrf_token"
CSRF_HEADER = "X-CSRF-Token"
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})

_LOCAL_USER = User(
    id=DEFAULT_USER,
    email="local@localhost",
    role=Role.ADMIN,
    created_at=datetime(2026, 1, 1, tzinfo=UTC),
    updated_at=datetime(2026, 1, 1, tzinfo=UTC),
)
LOCAL_PRINCIPAL = Principal(user=_LOCAL_USER)


def request_context(request: Request) -> Context:
    """Who is calling, for the audit log and the sign-in throttle.

    The address is the browser's, not the web tier's: ``X-Forwarded-For`` is honoured when the
    connection comes from a trusted proxy (see :mod:`robotics_curriculum.api.clientip`). The
    web app forwards the browser's ``User-Agent`` as its own.
    """
    state = request.app.state.rc
    assert isinstance(state, AppState)
    return Context(
        ip=client_address(
            request.client.host if request.client else None,
            request.headers.get("x-forwarded-for"),
            state.settings.trusted_proxies,
        ),
        user_agent=request.headers.get("user-agent"),
        request_id=request_id_var.get(),
        lang=lang_var.get(),
    )


Ctx = Annotated[Context, Depends(request_context)]


def get_auth(state: State) -> AuthService:
    """The auth service; 404 in local mode, where accounts do not exist."""
    if state.auth is None:
        raise HTTPException(404, "accounts are only available in server mode (RC_AUTH_MODE=server)")
    return state.auth


Auth = Annotated[AuthService, Depends(get_auth)]


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(401, detail, headers={"WWW-Authenticate": 'Bearer realm="rc"'})


def _deny(
    state: AppState,
    request: Request,
    status: int,
    detail: str,
    reason: str,
    user_id: int | None = None,
) -> HTTPException:
    """Audit a rejected request that carried credentials (SRV-07), then build the error."""
    if state.auth is not None:
        state.auth.record(
            request_context(request),
            "auth.denied",
            user_id,
            target_type="request",
            target_id=f"{request.method} {request.url.path}",
            detail={"reason": reason, "status": status},
        )
    if status == 401:
        return _unauthorized(detail)
    return HTTPException(status, detail)


def optional_principal(request: Request, state: State) -> Principal | None:
    """The caller from ``Authorization: Bearer <PAT>`` or the session cookie, if valid.

    The user id is also left on the request state, where the monitoring middleware reads it
    for the failed-request log (the middleware runs outside dependency injection).
    """
    principal = _authenticate(request, state)
    if principal is not None and principal is not LOCAL_PRINCIPAL:
        request.state.rc_user_id = principal.user.id
    return principal


def _authenticate(request: Request, state: State) -> Principal | None:
    if state.auth is None:
        return LOCAL_PRINCIPAL
    header = request.headers.get("authorization", "")
    if header:
        scheme, _, credentials = header.partition(" ")
        if scheme.lower() != "bearer" or not credentials.strip():
            raise _unauthorized("unsupported Authorization header (use Bearer <token>)")
        principal = state.auth.authenticate_token(credentials.strip())
        if principal is None:
            raise _deny(state, request, 401, "invalid or expired token", "bad_token")
        return principal
    cookie = request.cookies.get(SESSION_COOKIE)
    return state.auth.authenticate_session(cookie) if cookie else None


def allow_public_read(
    request: Request,
    state: State,
    principal: Annotated[Principal | None, Depends(optional_principal)],
) -> None:
    """Let an anonymous reader GET the curriculum when ``RC_PUBLIC_CONTENT=1`` (ADR 0016).

    Content and discussion reads use this, and only for safe methods: nothing personal is
    reachable without a session, because every endpoint that touches a user's data keeps
    :func:`get_principal`. With the flag off this is exactly :func:`get_principal`.
    """
    if state.settings.public_content and request.method in SAFE_METHODS:
        return
    get_principal(request, state, principal)


def get_principal(
    request: Request,
    state: State,
    principal: Annotated[Principal | None, Depends(optional_principal)],
) -> Principal:
    """Authenticated caller (401 otherwise). Enforces CSRF on cookie-authenticated writes
    and the PAT scope for the method (reads need ``read:progress``, writes
    ``write:progress``)."""
    if principal is None:
        raise _unauthorized("authentication required")
    if principal is LOCAL_PRINCIPAL:
        return principal
    unsafe = request.method not in SAFE_METHODS
    uid = principal.user.id
    if unsafe and not AuthService.check_csrf(principal, request.headers.get(CSRF_HEADER)):
        raise _deny(state, request, 403, f"missing or invalid {CSRF_HEADER} header", "csrf", uid)
    scope = Scope.WRITE_PROGRESS if unsafe else Scope.READ_PROGRESS
    if not principal.has_scope(scope):
        raise _deny(state, request, 403, f"token lacks the '{scope.value}' scope", "scope", uid)
    return principal


CurrentPrincipal = Annotated[Principal, Depends(get_principal)]


def require_verified_email(
    request: Request, state: State, principal: CurrentPrincipal
) -> Principal:
    """With ``RC_AUTH_REQUIRE_VERIFIED_EMAIL=1``, an unproven address may read but not write.

    Reads stay open so the reader can still find their way around (and reach the resend
    button) while the address is unconfirmed. Off by default: a deployment without SMTP
    could never let anyone past it, which is why starting with it on and no mail
    configuration is refused outright (``create_app``).
    """
    if state.auth is None or principal is LOCAL_PRINCIPAL:
        return principal
    if request.method in SAFE_METHODS or not state.auth.config.require_verified_email:
        return principal
    if principal.user.email_verified_at is not None:
        return principal
    raise _deny(
        state,
        request,
        403,
        "confirm your email address before saving anything: request a new link at "
        "POST /api/v1/auth/resend-verification",
        "email_unverified",
        principal.user.id,
    )


VerifiedPrincipal = Annotated[Principal, Depends(require_verified_email)]


def require_session(request: Request, state: State, principal: CurrentPrincipal) -> Principal:
    """Account-management endpoints refuse personal access tokens."""
    if principal.via_token:
        raise _deny(
            state,
            request,
            403,
            "this endpoint needs a browser session, not a token",
            "token_not_allowed",
            principal.user.id,
        )
    return principal


SessionPrincipal = Annotated[Principal, Depends(require_session)]


def require_admin(request: Request, state: State, principal: CurrentPrincipal) -> Principal:
    uid = principal.user.id
    if principal.user.role is not Role.ADMIN:
        raise _deny(state, request, 403, "admin role required", "role", uid)
    if principal.via_token and not principal.has_scope(Scope.ADMIN):
        raise _deny(state, request, 403, "token lacks the 'admin' scope", "scope", uid)
    return principal


AdminPrincipal = Annotated[Principal, Depends(require_admin)]


def current_user_id(principal: CurrentPrincipal) -> int:
    """The acting user: user 1 in local mode, the authenticated user in server mode."""
    return principal.user.id


# -- progress ------------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class ProgressFactory:
    """Opens a :class:`ProgressService` for one request (use as a context manager)."""

    state: AppState
    index: ContentIndex
    user_id: int

    @contextmanager
    def open(self) -> Iterator[ProgressService]:
        """Yield a service bound to the caller; core :class:`ProgressError` becomes 409."""
        store = open_progress_store(self.state.settings)
        try:
            yield ProgressService(
                store, self.index.courses, user_id=self.user_id, clock=self.state.clock
            )
        except ProgressError as exc:
            raise HTTPException(409, str(exc)) from None
        finally:
            store.close()


def open_progress_store(settings: Settings) -> ProgressStore:
    """``RC_DATABASE_URL`` if set (PostgreSQL), else SQLite in the data dir."""
    return open_store(settings.data_dir, settings.database_url or "")


def get_progress(
    state: State,
    index: Annotated[ContentIndex, Depends(get_index)],
    user_id: Annotated[int, Depends(current_user_id)],
) -> ProgressFactory:
    return ProgressFactory(state, index, user_id)


Index = Annotated[ContentIndex, Depends(get_index)]
Progress = Annotated[ProgressFactory, Depends(get_progress)]
