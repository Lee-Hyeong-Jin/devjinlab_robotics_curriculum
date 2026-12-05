"""Validation for database ID cursors used by the admin API."""

from fastapi import HTTPException

MAX_CURSOR = (1 << 63) - 1


def parse_cursor(value: str | None) -> int | None:
    if value is None:
        return None
    digits = value.lstrip("0") or "0"
    if not value or not value.isascii() or not value.isdecimal() or len(digits) > 19:
        raise HTTPException(422, "invalid cursor")
    cursor = int(digits)
    if cursor > MAX_CURSOR:
        raise HTTPException(422, "invalid cursor")
    return cursor
