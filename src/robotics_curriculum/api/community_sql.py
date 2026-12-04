"""Shared storage for community operations on SQLite and PostgreSQL."""

from fastapi import HTTPException
from sqlalchemy import Connection, Table, select
from sqlalchemy.dialects.postgresql import Insert as PgInsert
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import Insert as SqliteInsert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from robotics_curriculum.api.deps import AppState
from robotics_curriculum.auth.models import UserStatus
from robotics_curriculum.auth.schema import users
from robotics_curriculum.auth.store import SqlAuthStore


def community_store(state: AppState) -> SqlAuthStore:
    store = state.auth.store if state.auth else None
    if not isinstance(store, SqlAuthStore):
        raise HTTPException(404, "community requires server mode")
    return store


def conflict_insert(conn: Connection, table: Table) -> PgInsert | SqliteInsert:
    return pg_insert(table) if conn.dialect.name == "postgresql" else sqlite_insert(table)


def lock_active_members(conn: Connection, *member_ids: int) -> None:
    """Lock ordered by id so reciprocal follows and account removal serialize safely."""
    active = (
        conn.execute(
            select(users.c.id)
            .where(users.c.id.in_(member_ids), users.c.status == UserStatus.ACTIVE.value)
            .order_by(users.c.id)
            .with_for_update()
        )
        .scalars()
        .all()
    )
    if set(active) != set(member_ids):
        raise HTTPException(404, "community member not found")
