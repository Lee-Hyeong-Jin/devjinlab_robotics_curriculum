"""Normalize timestamps returned by SQLite and PostgreSQL."""

from datetime import UTC, datetime


def as_utc(value: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes; everything here is UTC."""
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=UTC)


def required_utc(value: datetime | None) -> datetime:
    aware = as_utc(value)
    assert aware is not None
    return aware
