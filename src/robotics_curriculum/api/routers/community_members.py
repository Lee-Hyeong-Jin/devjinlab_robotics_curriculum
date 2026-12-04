"""Account discovery and following for the community."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import Select, delete, func, select
from sqlalchemy.engine import RowMapping

from robotics_curriculum.api.community_sql import (
    community_store,
    conflict_insert,
    lock_active_members,
)
from robotics_curriculum.api.deps import SessionPrincipal, State, require_verified_email
from robotics_curriculum.api.problems import problem_responses
from robotics_curriculum.auth.models import UserStatus
from robotics_curriculum.auth.schema import community_follows as follows
from robotics_curriculum.auth.schema import users

router = APIRouter(
    prefix="/api/v1/community/members",
    tags=["discussion"],
    responses=problem_responses(401, 403, 404, 422),
)
MemberId = Annotated[int, Path(ge=1, le=2**31 - 1)]
PageNumber = Annotated[int, Query(ge=1, le=1_000_000)]
_PAGE_SIZE = 24
_active = users.c.status == UserStatus.ACTIVE.value


class CommunityMember(BaseModel):
    id: int
    display_name: str | None
    follower_count: int
    following_count: int
    following: bool
    can_follow: bool


class CommunityMemberPage(BaseModel):
    items: list[CommunityMember]
    page: int
    total_pages: int


def _select(viewer_id: int) -> Select[Any]:
    return select(
        users.c.id,
        users.c.display_name,
        select(func.count())
        .where(follows.c.followed_id == users.c.id)
        .correlate(users)
        .scalar_subquery()
        .label("follower_count"),
        select(func.count())
        .where(follows.c.follower_id == users.c.id)
        .correlate(users)
        .scalar_subquery()
        .label("following_count"),
        select(follows.c.follower_id)
        .where(follows.c.followed_id == users.c.id, follows.c.follower_id == viewer_id)
        .correlate(users)
        .exists()
        .label("following"),
    ).where(_active)


def _member(row: RowMapping, viewer_id: int) -> CommunityMember:
    return CommunityMember(**row, can_follow=row["id"] != viewer_id)


@router.get("")
def list_members(
    state: State,
    viewer: SessionPrincipal,
    page: PageNumber = 1,
    scope: Literal["all", "followers", "following"] = "all",
) -> CommunityMemberPage:
    user_id = viewer.user.id
    query = _select(user_id)
    if scope == "followers":
        query = query.where(
            users.c.id.in_(select(follows.c.follower_id).where(follows.c.followed_id == user_id))
        )
    if scope == "following":
        query = query.where(
            users.c.id.in_(select(follows.c.followed_id).where(follows.c.follower_id == user_id))
        )
    with community_store(state).engine.connect() as conn:
        total = conn.execute(select(func.count()).select_from(query.subquery())).scalar_one()
        pages = max(1, (total + _PAGE_SIZE - 1) // _PAGE_SIZE)
        page = min(page, pages)
        rows = conn.execute(
            query.order_by(users.c.id.desc()).offset((page - 1) * _PAGE_SIZE).limit(_PAGE_SIZE)
        ).mappings()
        return CommunityMemberPage(
            items=[_member(row, user_id) for row in rows], page=page, total_pages=pages
        )


@router.get("/{member_id}")
def get_member(member_id: MemberId, state: State, viewer: SessionPrincipal) -> CommunityMember:
    with community_store(state).engine.connect() as conn:
        row = (
            conn.execute(_select(viewer.user.id).where(users.c.id == member_id))
            .mappings()
            .one_or_none()
        )
        if row is None:
            raise HTTPException(404, "community member not found")
        return _member(row, viewer.user.id)


@router.put("/{member_id}/follow", status_code=204, dependencies=[Depends(require_verified_email)])
def follow_member(member_id: MemberId, state: State, viewer: SessionPrincipal) -> None:
    if member_id == viewer.user.id:
        raise HTTPException(422, "you cannot follow yourself")
    with community_store(state).engine.begin() as conn:
        lock_active_members(conn, viewer.user.id, member_id)
        conn.execute(
            conflict_insert(conn, follows)
            .values(follower_id=viewer.user.id, followed_id=member_id)
            .on_conflict_do_nothing()
        )


@router.delete("/{member_id}/follow", status_code=204)
def unfollow_member(member_id: MemberId, state: State, viewer: SessionPrincipal) -> None:
    with community_store(state).engine.begin() as conn:
        conn.execute(
            delete(follows).where(
                follows.c.follower_id == viewer.user.id, follows.c.followed_id == member_id
            )
        )
