"""Read models and aggregates for account operators."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, tzinfo

from robotics_curriculum.auth.models import (
    ApiToken,
    AuditEntry,
    AuthSession,
    Identity,
    Role,
    User,
    UserStatus,
)
from robotics_curriculum.auth.store import AuthStore

# -- operator views (P3-1) ----------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class AccountsOverview:
    """Account, sign-in and session totals for the admin overview."""

    total: int
    by_role: dict[Role, int]
    by_status: dict[UserStatus, int]
    unverified: int
    stale_unverified: int
    """Active accounts older than a week whose address was never verified."""
    new_7d: int
    new_30d: int
    signups_daily: list[tuple[date, int]]
    """One entry per day (in the service's zone) for the last 14 days, oldest first, zero
    days included."""
    active_sessions: int
    logins_24h: tuple[int, int]
    """(successful, failed)."""
    logins_7d: tuple[int, int]
    mail_enabled: bool
    audit_retention_days: int


@dataclass(frozen=True, slots=True)
class UserDetail:
    """Everything an operator needs to answer "what is going on with this account"."""

    user: User
    sessions: list[AuthSession]
    tokens: list[ApiToken]
    identities: list[Identity]
    failed_logins_24h: int
    recent_audit: list[AuditEntry]


SIGNUP_TREND_DAYS = 14
STALE_UNVERIFIED_AFTER = timedelta(days=7)


def account_growth(store: AuthStore, now: datetime) -> tuple[int, int, int]:
    """Total accounts and sign-ups over the last 7 and 30 days."""
    count = store.count_users
    return (
        count(),
        count(created_since=now - timedelta(days=7)),
        count(created_since=now - timedelta(days=30)),
    )


def accounts_overview(
    store: AuthStore, now: datetime, tz: tzinfo, *, mail_enabled: bool, audit_retention_days: int
) -> AccountsOverview:
    """Totals for the admin overview, read in one go from the auth tables."""
    count = store.count_users
    first_day = (now - timedelta(days=SIGNUP_TREND_DAYS - 1)).astimezone(tz).date()
    per_day: dict[date, int] = {
        first_day + timedelta(days=offset): 0 for offset in range(SIGNUP_TREND_DAYS)
    }
    # Local midnight of the first day, as an instant for the query.
    start = datetime(first_day.year, first_day.month, first_day.day, tzinfo=tz)
    for created in store.signup_times(start.astimezone(UTC)):
        day = created.astimezone(tz).date()
        if day in per_day:
            per_day[day] += 1
    total, new_7d, new_30d = account_growth(store, now)
    return AccountsOverview(
        total=total,
        by_role={role: count(role=role) for role in Role},
        by_status={status: count(status=status) for status in UserStatus},
        unverified=count(verified=False, status=UserStatus.ACTIVE),
        stale_unverified=count(
            verified=False,
            status=UserStatus.ACTIVE,
            created_before=now - STALE_UNVERIFIED_AFTER,
        ),
        new_7d=new_7d,
        new_30d=new_30d,
        signups_daily=sorted(per_day.items()),
        active_sessions=store.count_active_sessions(now),
        logins_24h=store.login_counts(now - timedelta(hours=24)),
        logins_7d=store.login_counts(now - timedelta(days=7)),
        mail_enabled=mail_enabled,
        audit_retention_days=audit_retention_days,
    )
