"""Lesson comments and a site-wide community board."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, StringConstraints
from sqlalchemy import Connection, delete, insert, select, true
from sqlalchemy.engine import RowMapping
from sqlalchemy.exc import IntegrityError
from sqlalchemy.sql.elements import ColumnElement

from robotics_curriculum.api.deps import (
    Index,
    SessionPrincipal,
    State,
    allow_public_read,
    optional_principal,
    require_verified_email,
)
from robotics_curriculum.api.problems import problem_responses
from robotics_curriculum.auth.models import Role
from robotics_curriculum.auth.schema import discussion_entries as entries
from robotics_curriculum.auth.schema import users
from robotics_curriculum.auth.service import Principal
from robotics_curriculum.auth.store import SqlAuthStore

router = APIRouter(
    prefix="/api/v1",
    tags=["discussion"],
    responses=problem_responses(401, 403, 404, 422, 503),
)
_READ = [Depends(allow_public_read)]
_WRITE = [Depends(require_verified_email)]
Viewer = Annotated[Principal | None, Depends(optional_principal)]
EntryId = Annotated[int, Path(gt=0, le=2**63 - 1)]
Before = Annotated[int | None, Query(gt=0, le=2**63 - 1)]
_PAGE_SIZE = 30
_posts = entries.c.title.is_not(None)
_select = select(entries, users.c.display_name).join(users, entries.c.user_id == users.c.id)


class CommentInput(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class PostInput(CommentInput):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class DiscussionEntry(BaseModel):
    id: int
    title: str | None
    body: str
    author: str | None
    created_at: datetime
    can_delete: bool


class DiscussionPage(BaseModel):
    enabled: bool = True
    items: list[DiscussionEntry] = []
    next_before: int | None = None


def _store(state: State) -> SqlAuthStore:
    store = state.auth.store if state.auth else None
    if not isinstance(store, SqlAuthStore):
        raise HTTPException(404, "discussion requires server mode")
    return store


def _can_delete(user_id: ColumnElement[int], viewer: Principal) -> ColumnElement[bool]:
    return true() if viewer.user.role is Role.ADMIN else user_id == viewer.user.id


def _entry(row: RowMapping, viewer: Principal | None) -> DiscussionEntry:
    return DiscussionEntry(
        id=row["id"],
        title=row["title"],
        body=row["body"],
        author=row["display_name"],
        created_at=row["created_at"].astimezone(UTC)
        if row["created_at"].tzinfo
        else row["created_at"].replace(tzinfo=UTC),
        can_delete=bool(
            viewer and (viewer.user.id == row["user_id"] or viewer.user.role is Role.ADMIN)
        ),
    )


def _page(
    state: State,
    viewer: Viewer,
    scope: ColumnElement[bool],
    before: Before,
    *,
    post_id: int | None = None,
) -> DiscussionPage:
    if state.auth is None:
        return DiscussionPage(enabled=False)
    query = _select.where(scope).order_by(entries.c.id.desc()).limit(_PAGE_SIZE + 1)
    if before is not None:
        query = query.where(entries.c.id < before)
    with _store(state).engine.connect() as conn:
        if post_id is not None:
            _post(conn, post_id)
        items = [_entry(row, viewer) for row in conn.execute(query).mappings()]
    next_before = items[_PAGE_SIZE - 1].id if len(items) > _PAGE_SIZE else None
    return DiscussionPage(items=items[:_PAGE_SIZE], next_before=next_before)


def _post(conn: Connection, post_id: int) -> RowMapping:
    row = conn.execute(_select.where(_posts, entries.c.id == post_id)).mappings().one_or_none()
    if row is None:
        raise HTTPException(404, "community post not found")
    return row


def _create(
    state: State,
    viewer: Principal,
    body: str,
    *,
    title: str | None = None,
    lesson_id: str | None = None,
    thread_id: int | None = None,
) -> DiscussionEntry:
    with _store(state).engine.begin() as conn:
        if thread_id is not None:
            _post(conn, thread_id)
        try:
            entry_id = conn.execute(
                insert(entries)
                .values(
                    user_id=viewer.user.id,
                    body=body,
                    title=title,
                    lesson_id=lesson_id,
                    thread_id=thread_id,
                    created_at=state.clock(),
                )
                .returning(entries.c.id)
            ).scalar_one()
        except IntegrityError:
            if thread_id is None:
                raise
            # The parent may have been deleted after the existence check.
            raise HTTPException(404, "community post not found") from None
        row = conn.execute(_select.where(entries.c.id == entry_id)).mappings().one()
    return _entry(row, viewer)


@router.get("/lessons/{lesson_id}/comments", dependencies=_READ)
def list_lesson_comments(
    lesson_id: str, state: State, index: Index, viewer: Viewer, before: Before = None
) -> DiscussionPage:
    index.lesson(lesson_id)
    return _page(state, viewer, entries.c.lesson_id == lesson_id, before)


@router.post("/lessons/{lesson_id}/comments", status_code=201, dependencies=_WRITE)
def add_lesson_comment(
    lesson_id: str, body: CommentInput, state: State, index: Index, viewer: SessionPrincipal
) -> DiscussionEntry:
    index.lesson(lesson_id)
    return _create(state, viewer, body.body, lesson_id=lesson_id)


@router.get("/community/posts", dependencies=_READ)
def list_posts(state: State, viewer: Viewer, before: Before = None) -> DiscussionPage:
    return _page(state, viewer, _posts, before)


@router.post("/community/posts", status_code=201, dependencies=_WRITE)
def add_post(body: PostInput, state: State, viewer: SessionPrincipal) -> DiscussionEntry:
    return _create(state, viewer, body.body, title=body.title)


@router.get("/community/posts/{post_id}", dependencies=_READ)
def get_post(post_id: EntryId, state: State, viewer: Viewer) -> DiscussionEntry:
    with _store(state).engine.connect() as conn:
        return _entry(_post(conn, post_id), viewer)


@router.get("/community/posts/{post_id}/replies", dependencies=_READ)
def list_replies(
    post_id: EntryId, state: State, viewer: Viewer, before: Before = None
) -> DiscussionPage:
    return _page(state, viewer, entries.c.thread_id == post_id, before, post_id=post_id)


@router.post("/community/posts/{post_id}/replies", status_code=201, dependencies=_WRITE)
def add_reply(
    post_id: EntryId, body: CommentInput, state: State, viewer: SessionPrincipal
) -> DiscussionEntry:
    return _create(state, viewer, body.body, thread_id=post_id)


@router.delete("/discussion/{entry_id}", status_code=204)
def delete_entry(entry_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    with _store(state).engine.begin() as conn:
        removed = conn.execute(
            delete(entries)
            .where(entries.c.id == entry_id, _can_delete(entries.c.user_id, viewer))
            .returning(entries.c.id)
        ).scalar_one_or_none()
        if removed is None:
            raise HTTPException(404, "discussion entry not found")
