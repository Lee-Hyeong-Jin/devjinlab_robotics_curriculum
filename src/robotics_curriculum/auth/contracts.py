"""Configuration, caller context and errors for the auth service."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import timedelta

from robotics_curriculum.auth.models import ApiToken, AuthSession, Role, Scope, User

# -- errors ------------------------------------------------------------------------------


class AuthError(Exception):
    """A refusal the caller can act on.

    ``detail`` is the English sentence (logs, the CLI). ``code`` is a stable name for the same
    refusal: the API puts it in the problem body and uses it to find the sentence in the
    reader's language, so a Korean screen does not show ``invalid email or password``.
    ``params`` fill that sentence's placeholders.
    """

    status = 400

    def __init__(
        self,
        detail: str,
        *,
        headers: dict[str, str] | None = None,
        code: str | None = None,
        params: dict[str, object] | None = None,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        self.headers = headers
        self.code = code
        self.params = params or {}


class InvalidCredentials(AuthError):
    status = 401


class Forbidden(AuthError):
    status = 403


class NotFound(AuthError):
    status = 404


class Conflict(AuthError):
    status = 409


class Invalid(AuthError):
    status = 422


class Throttled(AuthError):
    status = 429


class Unavailable(AuthError):
    status = 503


# -- config / context ---------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class AuthConfig:
    session_idle: timedelta = timedelta(days=14)
    session_absolute: timedelta = timedelta(days=30)
    login_window: timedelta = timedelta(minutes=15)
    max_failures_account: int = 5
    max_failures_ip: int = 20
    reset_ttl: timedelta = timedelta(minutes=30)
    verify_ttl: timedelta = timedelta(hours=24)
    audit_retention: timedelta = timedelta(days=90)
    allow_signup: bool = True
    require_verified_email: bool = False
    bootstrap_admin_email: str | None = None
    reset_window: timedelta = timedelta(minutes=15)
    max_resets_per_window: int = 3
    max_resets_per_ip: int = 10
    public_url: str = "http://localhost:3000"
    api_base_url: str | None = None
    pepper: str = ""

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> AuthConfig:
        """``RC_AUTH_*`` variables; unset ones keep the defaults."""

        def days(name: str, default: timedelta) -> timedelta:
            value = env.get(name)
            return timedelta(days=int(value)) if value else default

        base = cls()
        return cls(
            session_idle=days("RC_AUTH_SESSION_DAYS", base.session_idle),
            audit_retention=days("RC_AUTH_AUDIT_RETENTION_DAYS", base.audit_retention),
            allow_signup=env.get("RC_AUTH_ALLOW_SIGNUP", "1") != "0",
            require_verified_email=env.get("RC_AUTH_REQUIRE_VERIFIED_EMAIL", "0") == "1",
            bootstrap_admin_email=(env.get("RC_AUTH_ADMIN_EMAIL") or "").lower() or None,
            public_url=env.get("RC_PUBLIC_URL") or base.public_url,
            api_base_url=env.get("RC_API_BASE_URL") or None,
            pepper=env.get("RC_AUTH_PEPPER", ""),
        )


@dataclass(frozen=True, slots=True)
class Context:
    """Who is calling from where, for the audit log."""

    ip: str | None = None
    user_agent: str | None = None
    request_id: str | None = None
    lang: str | None = None
    """Language the caller asked for; account e-mails are written in it."""


@dataclass(frozen=True, slots=True)
class Principal:
    """An authenticated caller: a browser session or a personal access token."""

    user: User
    session: AuthSession | None = None
    token: ApiToken | None = None

    @property
    def via_token(self) -> bool:
        return self.token is not None

    def has_scope(self, scope: Scope) -> bool:
        """Sessions carry every scope their role allows; PATs only the granted ones."""
        if self.token is None:
            return scope is not Scope.ADMIN or self.user.role is Role.ADMIN
        return scope in self.token.scopes


@dataclass(frozen=True, slots=True)
class LoginResult:
    user: User
    session: AuthSession
    session_token: str = field(repr=False)
    csrf_token: str = field(repr=False)
