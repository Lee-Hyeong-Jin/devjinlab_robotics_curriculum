"""Audit persistence sharing the account store's transaction boundary."""

from __future__ import annotations

import json
from abc import ABC, abstractmethod
from contextlib import AbstractContextManager
from datetime import datetime
from typing import Any

from sqlalchemy import Connection, and_, case, func, insert, or_, select, true, update

from robotics_curriculum.auth.models import AuditEntry
from robotics_curriculum.auth.schema import audit_log
from robotics_curriculum.auth.timestamps import required_utc


class SqlAuditStore(ABC):
    @abstractmethod
    def _tx(self) -> AbstractContextManager[Connection]:
        """Open or reuse the caller's transaction."""

    # -- audit ----------------------------------------------------------------------------

    def audit(
        self,
        action: str,
        now: datetime,
        *,
        actor_user_id: int | None,
        actor_ip: str | None,
        target_type: str | None = None,
        target_id: str | None = None,
        detail: dict[str, Any] | None = None,
        request_id: str | None = None,
    ) -> None:
        with self._tx() as conn:
            conn.execute(
                insert(audit_log).values(
                    at=now,
                    actor_user_id=actor_user_id,
                    actor_ip=actor_ip,
                    action=action,
                    target_type=target_type,
                    target_id=target_id,
                    detail_json=json.dumps(detail or {}, ensure_ascii=False, default=str),
                    request_id=request_id,
                )
            )

    def list_audit(
        self,
        limit: int,
        before_id: int | None = None,
        actor_user_id: int | None = None,
        *,
        action_prefix: str | None = None,
        target_type: str | None = None,
        target_id: str | None = None,
        since: datetime | None = None,
        until: datetime | None = None,
        involving_user_id: int | None = None,
        actor_visible_since: datetime | None = None,
    ) -> list[AuditEntry]:
        """Audit entries, newest first.

        ``action_prefix`` matches the start of the action name (``user.`` finds every user
        change). ``involving_user_id`` finds entries the user made *or* was the target of,
        which is what an operator looking at one account needs.
        """
        actor_visible = (
            true() if actor_visible_since is None else audit_log.c.at >= actor_visible_since
        )
        query = (
            select(
                audit_log.c.id,
                audit_log.c.at,
                case((actor_visible, audit_log.c.actor_user_id)).label("actor_user_id"),
                case((actor_visible, audit_log.c.actor_ip)).label("actor_ip"),
                audit_log.c.action,
                audit_log.c.target_type,
                audit_log.c.target_id,
                audit_log.c.detail_json,
                audit_log.c.request_id,
            )
            .order_by(audit_log.c.id.desc())
            .limit(limit)
        )
        if before_id is not None:
            query = query.where(audit_log.c.id < before_id)
        if actor_user_id is not None:
            query = query.where(audit_log.c.actor_user_id == actor_user_id, actor_visible)
        if action_prefix:
            query = query.where(
                func.substr(audit_log.c.action, 1, len(action_prefix)) == action_prefix
            )
        if target_type:
            query = query.where(audit_log.c.target_type == target_type)
        if target_id:
            query = query.where(audit_log.c.target_id == target_id)
        if since is not None:
            query = query.where(audit_log.c.at >= since)
        if until is not None:
            query = query.where(audit_log.c.at < until)
        if involving_user_id is not None:
            query = query.where(
                or_(
                    and_(audit_log.c.actor_user_id == involving_user_id, actor_visible),
                    and_(
                        audit_log.c.target_type == "user",
                        audit_log.c.target_id == str(involving_user_id),
                    ),
                )
            )
        with self._tx() as conn:
            rows = conn.execute(query).mappings().all()
        return [
            AuditEntry(
                id=r["id"],
                at=required_utc(r["at"]),
                actor_user_id=r["actor_user_id"],
                actor_ip=r["actor_ip"],
                action=r["action"],
                target_type=r["target_type"],
                target_id=r["target_id"],
                detail=json.loads(r["detail_json"] or "{}"),
                request_id=r["request_id"],
            )
            for r in rows
        ]

    def anonymize_actor(self, user_id: int) -> int:
        """Remove one user's id and IPs from every audit entry they made (account deletion)."""
        with self._tx() as conn:
            return conn.execute(
                update(audit_log)
                .where(audit_log.c.actor_user_id == user_id)
                .values(actor_user_id=None, actor_ip=None)
            ).rowcount

    def anonymize_audit(self, before: datetime, *, dry_run: bool = False) -> int:
        """Drop personal identifiers (actor id, IP) from entries older than ``before``."""
        eligible = and_(
            audit_log.c.at < before,
            or_(audit_log.c.actor_user_id.is_not(None), audit_log.c.actor_ip.is_not(None)),
        )
        with self._tx() as conn:
            if dry_run:
                return int(
                    conn.execute(
                        select(func.count()).select_from(audit_log).where(eligible)
                    ).scalar_one()
                )
            return conn.execute(
                update(audit_log).where(eligible).values(actor_user_id=None, actor_ip=None)
            ).rowcount
