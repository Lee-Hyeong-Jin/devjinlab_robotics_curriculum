"""Lesson comments and a site-wide community board."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import Connection, Select, Table, delete, func, insert, literal, select, true
from sqlalchemy.engine import RowMapping
from sqlalchemy.exc import IntegrityError
from sqlalchemy.sql.elements import ColumnElement

from robotics_curriculum.api.community_sql import (
    community_store,
    conflict_insert,
    lock_active_members,
)
from robotics_curriculum.api.deps import (
    Index,
    SessionPrincipal,
    State,
    allow_public_read,
    get_index,
    get_principal,
    optional_principal,
    require_session,
    require_verified_email,
)
from robotics_curriculum.api.discussion_images import ImageInput, decode_image
from robotics_curriculum.api.problems import problem_responses
from robotics_curriculum.auth.models import Role, UserStatus
from robotics_curriculum.auth.schema import discussion_dislikes as dislikes
from robotics_curriculum.auth.schema import discussion_entries as entries
from robotics_curriculum.auth.schema import discussion_images as images
from robotics_curriculum.auth.schema import discussion_likes as likes
from robotics_curriculum.auth.schema import discussion_saved as saved
from robotics_curriculum.auth.schema import discussion_views as views
from robotics_curriculum.auth.schema import users
from robotics_curriculum.auth.service import Principal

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
PostScope = Literal["all", "written", "liked", "saved"]
PostSort = Literal["latest", "views", "popular", "likes", "comments"]
PageNumber = Annotated[int, Query(ge=1, le=1_000_000)]
_PAGE_SIZE = 30
_posts = entries.c.title.is_not(None)
_replies = entries.alias("replies")
_comment_count = (
    select(func.count())
    .select_from(_replies)
    .where(_replies.c.thread_id == entries.c.id)
    .correlate(entries)
    .scalar_subquery()
)
_like_count = (
    select(func.count())
    .select_from(likes)
    .where(likes.c.post_id == entries.c.id)
    .correlate(entries)
    .scalar_subquery()
)
_dislike_count = (
    select(func.count())
    .select_from(dislikes)
    .where(dislikes.c.post_id == entries.c.id)
    .correlate(entries)
    .scalar_subquery()
)
_view_count = func.coalesce(
    select(views.c.count)
    .where(views.c.post_id == entries.c.id)
    .correlate(entries)
    .scalar_subquery(),
    0,
)
_select = select(entries, users.c.display_name, users.c.status.label("author_status")).join(
    users, entries.c.user_id == users.c.id
)


def _with_counts(viewer: Principal | None) -> Select[Any]:
    def reacted(table: Table) -> ColumnElement[bool]:
        if viewer is None:
            return literal(False)
        return (
            select(table.c.post_id)
            .where(table.c.post_id == entries.c.id, table.c.user_id == viewer.user.id)
            .correlate(entries)
            .exists()
        )

    return _select.add_columns(
        _comment_count.label("comment_count"),
        _like_count.label("like_count"),
        _view_count.label("view_count"),
        reacted(likes).label("liked"),
        _dislike_count.label("dislike_count"),
        reacted(dislikes).label("disliked"),
        reacted(saved).label("saved"),
    )


class CommentInput(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4400)]
    images: list[ImageInput] = Field(default_factory=list, max_length=3)


class PostInput(CommentInput):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class DiscussionEntry(BaseModel):
    id: int
    title: str | None
    body: str
    author: str | None
    created_at: datetime
    can_delete: bool
    author_id: int | None
    view_count: int = 0
    like_count: int = 0
    comment_count: int = 0
    liked: bool = False
    dislike_count: int = 0
    disliked: bool = False
    saved: bool = False


class DiscussionPage(BaseModel):
    enabled: bool = True
    items: list[DiscussionEntry] = []
    next_before: int | None = None


class CommunityPostPage(DiscussionPage):
    page: int = 1
    total_pages: int = 1
    total_posts: int = 0


class PostViewCount(BaseModel):
    view_count: int


def _can_delete(user_id: ColumnElement[int], viewer: Principal) -> ColumnElement[bool]:
    return true() if viewer.user.role is Role.ADMIN else user_id == viewer.user.id


def _entry(row: RowMapping, viewer: Principal | None) -> DiscussionEntry:
    return DiscussionEntry(
        id=row["id"],
        title=row["title"],
        body=row["body"],
        author=row["display_name"],
        author_id=row["user_id"] if row["author_status"] == UserStatus.ACTIVE.value else None,
        view_count=row.get("view_count", 0),
        like_count=row.get("like_count", 0),
        comment_count=row.get("comment_count", 0),
        liked=row.get("liked", False),
        dislike_count=row.get("dislike_count", 0),
        disliked=row.get("disliked", False),
        saved=row.get("saved", False),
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
    with community_store(state).engine.connect() as conn:
        if post_id is not None:
            _post(conn, post_id)
        items = [_entry(row, viewer) for row in conn.execute(query).mappings()]
    next_before = items[_PAGE_SIZE - 1].id if len(items) > _PAGE_SIZE else None
    return DiscussionPage(items=items[:_PAGE_SIZE], next_before=next_before)


def _post(conn: Connection, post_id: int, viewer: Principal | None = None) -> RowMapping:
    row = (
        conn.execute(_with_counts(viewer).where(_posts, entries.c.id == post_id))
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise HTTPException(404, "community post not found")
    return row


def _create(
    state: State,
    viewer: Principal,
    content: CommentInput,
    *,
    title: str | None = None,
    lesson_id: str | None = None,
    thread_id: int | None = None,
) -> DiscussionEntry:
    uploads = [decode_image(image) for image in content.images]
    if len({image.id for image in uploads}) != len(uploads):
        raise HTTPException(422, "duplicate image")
    body = content.body
    for image in uploads:
        path = f"/discussion-media/{image.id}"
        if path not in body:
            body = f"{body}\n\n![]({path})".strip()
    if not body:
        raise HTTPException(422, "enter a message or attach an image")
    with community_store(state).engine.begin() as conn:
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
        if uploads:
            try:
                conn.execute(
                    insert(images),
                    [
                        {
                            "id": image.id,
                            "entry_id": entry_id,
                            "media_type": image.media_type,
                            "data": image.data,
                        }
                        for image in uploads
                    ],
                )
            except IntegrityError:
                raise HTTPException(409, "image already exists") from None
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
    return _create(state, viewer, body, lesson_id=lesson_id)


@router.get("/community/posts")
def list_posts(
    state: State,
    viewer: SessionPrincipal,
    before: Before = None,
    page: PageNumber = 1,
    sort: PostSort = "latest",
    scope: PostScope = "all",
) -> CommunityPostPage:
    if state.auth is None:
        return CommunityPostPage(enabled=False)
    if before is not None and (page != 1 or sort != "latest"):
        raise HTTPException(422, "before can only be used with the latest sort and no page")
    user_id = viewer.user.id
    predicates: list[ColumnElement[bool]] = [_posts]
    if scope == "written":
        predicates.append(entries.c.user_id == user_id)
    elif scope != "all":
        relation = likes if scope == "liked" else saved
        predicates.append(
            entries.c.id.in_(select(relation.c.post_id).where(relation.c.user_id == user_id))
        )
    order = {
        "latest": entries.c.id,
        "views": _view_count,
        "likes": _like_count,
        "comments": _comment_count,
        "popular": _like_count * 5 + _comment_count * 3 + _view_count,
    }[sort]
    with community_store(state).engine.connect() as conn:
        total = int(
            conn.execute(select(func.count()).select_from(entries).where(*predicates)).scalar_one()
        )
        pages = max(1, (total + _PAGE_SIZE - 1) // _PAGE_SIZE)
        page = min(page, pages)
        # Rank only the matching IDs before fetching response fields and viewer reactions.
        ranked = (
            select(entries.c.id, order.label("rank"))
            .where(*predicates)
            .order_by(order.desc(), entries.c.id.desc())
        )
        ranked = (
            ranked.where(entries.c.id < before)
            if before is not None
            else ranked.offset((page - 1) * _PAGE_SIZE)
        )
        selected = ranked.limit(_PAGE_SIZE + 1).subquery()
        query = (
            _with_counts(viewer)
            .join(selected, entries.c.id == selected.c.id)
            .order_by(selected.c.rank.desc(), entries.c.id.desc())
        )
        items = [_entry(row, viewer) for row in conn.execute(query).mappings()]
    return CommunityPostPage(
        items=items[:_PAGE_SIZE],
        page=page,
        total_pages=pages,
        total_posts=total,
        next_before=items[_PAGE_SIZE - 1].id
        if sort == "latest" and len(items) > _PAGE_SIZE
        else None,
    )


@router.post("/community/posts", status_code=201, dependencies=_WRITE)
def add_post(body: PostInput, state: State, viewer: SessionPrincipal) -> DiscussionEntry:
    return _create(state, viewer, body, title=body.title)


@router.get("/community/posts/{post_id}")
def get_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> DiscussionEntry:
    with community_store(state).engine.connect() as conn:
        return _entry(_post(conn, post_id, viewer), viewer)


@router.post("/community/posts/{post_id}/views")
def record_post_view(post_id: EntryId, state: State, viewer: SessionPrincipal) -> PostViewCount:
    with community_store(state).engine.begin() as conn:
        statement = conflict_insert(conn, views).from_select(
            ["post_id", "count"],
            select(entries.c.id, literal(1)).where(_posts, entries.c.id == post_id),
        )
        count = conn.execute(
            statement.on_conflict_do_update(
                index_elements=[views.c.post_id],
                set_={"count": views.c.count + 1},
            ).returning(views.c.count)
        ).scalar_one_or_none()
        if count is None:
            raise HTTPException(404, "community post not found")
        return PostViewCount(view_count=count)


def _set_reaction(
    post_id: int, state: State, viewer: Principal, reaction: Table, opposite: Table
) -> None:
    user_id = viewer.user.id
    with community_store(state).engine.begin() as conn:
        lock_active_members(conn, user_id)
        _post(conn, post_id)
        conn.execute(
            delete(opposite).where(opposite.c.post_id == post_id, opposite.c.user_id == user_id)
        )
        try:
            conn.execute(
                conflict_insert(conn, reaction)
                .values(post_id=post_id, user_id=user_id)
                .on_conflict_do_nothing()
            )
        except IntegrityError:
            raise HTTPException(404, "community post not found") from None


def _clear_reaction(post_id: int, state: State, viewer: Principal, reaction: Table) -> None:
    with community_store(state).engine.begin() as conn:
        conn.execute(
            delete(reaction).where(
                reaction.c.post_id == post_id, reaction.c.user_id == viewer.user.id
            )
        )


@router.put("/community/posts/{post_id}/like", status_code=204, dependencies=_WRITE)
def like_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    _set_reaction(post_id, state, viewer, likes, dislikes)


@router.delete("/community/posts/{post_id}/like", status_code=204)
def unlike_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    _clear_reaction(post_id, state, viewer, likes)


@router.put("/community/posts/{post_id}/dislike", status_code=204, dependencies=_WRITE)
def dislike_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    _set_reaction(post_id, state, viewer, dislikes, likes)


@router.delete("/community/posts/{post_id}/dislike", status_code=204)
def undislike_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    _clear_reaction(post_id, state, viewer, dislikes)


@router.get("/community/posts/{post_id}/replies")
def list_replies(
    post_id: EntryId, state: State, viewer: SessionPrincipal, before: Before = None
) -> DiscussionPage:
    return _page(state, viewer, entries.c.thread_id == post_id, before, post_id=post_id)


@router.post("/community/posts/{post_id}/replies", status_code=201, dependencies=_WRITE)
def add_reply(
    post_id: EntryId, body: CommentInput, state: State, viewer: SessionPrincipal
) -> DiscussionEntry:
    return _create(state, viewer, body, thread_id=post_id)


@router.delete("/discussion/{entry_id}", status_code=204)
def delete_entry(entry_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    with community_store(state).engine.begin() as conn:
        removed = conn.execute(
            delete(entries)
            .where(entries.c.id == entry_id, _can_delete(entries.c.user_id, viewer))
            .returning(entries.c.id)
        ).scalar_one_or_none()
        if removed is None:
            raise HTTPException(404, "discussion entry not found")


@router.put("/community/posts/{post_id}/saved", status_code=204, dependencies=_WRITE)
def save_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    with community_store(state).engine.begin() as conn:
        lock_active_members(conn, viewer.user.id)
        _post(conn, post_id)
        try:
            conn.execute(
                conflict_insert(conn, saved)
                .values(post_id=post_id, user_id=viewer.user.id)
                .on_conflict_do_nothing()
            )
        except IntegrityError:
            raise HTTPException(404, "community post not found") from None


@router.delete("/community/posts/{post_id}/saved", status_code=204)
def unsave_post(post_id: EntryId, state: State, viewer: SessionPrincipal) -> None:
    _clear_reaction(post_id, state, viewer, saved)


@router.get("/discussion/images/{image_id}", response_class=Response)
def get_discussion_image(
    image_id: UUID, request: Request, state: State, viewer: Viewer
) -> Response:
    query = (
        select(images.c.data, images.c.media_type, entries.c.lesson_id)
        .join(entries, entries.c.id == images.c.entry_id)
        .where(images.c.id == str(image_id))
    )
    public_lesson = viewer is None and state.settings.public_content
    if public_lesson:
        query = query.where(entries.c.lesson_id.is_not(None))
    else:
        require_session(request, state, get_principal(request, state, viewer))
    with community_store(state).engine.connect() as conn:
        image = conn.execute(query).one_or_none()
    if image is None:
        raise HTTPException(404, "image not found")
    if public_lesson:
        get_index(state).lesson(image.lesson_id)
    return Response(
        image.data,
        media_type=image.media_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )
