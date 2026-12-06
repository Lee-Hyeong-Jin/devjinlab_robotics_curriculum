"""Learner progress: the ``rc status|next|start|stop|log|done`` and ``progress export``
use cases over :class:`~robotics_curriculum.progress.ProgressService`.

Unknown lesson / course ids are 404. A core :class:`ProgressError` (a timer is already
running, no timer is running, ...) is 409.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, status

from robotics_curriculum.api.deps import (
    CurrentPrincipal,
    Index,
    Progress,
    State,
    get_principal,
    require_verified_email,
)
from robotics_curriculum.api.log import lang_var
from robotics_curriculum.api.problems import problem_responses
from robotics_curriculum.api.schemas import (
    DoneRequest,
    DoneResult,
    LessonState,
    LogRequest,
    NextLesson,
    StageStat,
    StartRequest,
    Status,
    StopRequest,
    StudyCalendar,
    StudyCalendarDay,
    StudySession,
    WeekStat,
)
from robotics_curriculum.content.paths import PathError, resolve_path
from robotics_curriculum.learn.stats import activity_counts, dashboard, streak
from robotics_curriculum.progress import LessonProgress

router = APIRouter(
    dependencies=[Depends(get_principal), Depends(require_verified_email)],
    prefix="/api/v1/progress",
    tags=["progress"],
    responses=problem_responses(403, 404, 409, 422, 503),
)

CourseFilter = Annotated[str | None, Query(alias="course", description="Only this course id.")]


@router.get("/status", response_model=Status)
def get_status(
    index: Index,
    progress: Progress,
    state: State,
    viewer: CurrentPrincipal,
    course_id: CourseFilter = None,
) -> Status:
    """Every lesson's progress in teaching order, the running timer, and the dashboard numbers.

    The dashboard part (``stages``, ``week``, ``streak_days``, ``due_cards``) is the same
    aggregate the static site and ``rc status`` show, and covers every course even when
    ``course`` narrows the lesson list.
    """
    if course_id is not None:
        index.course(course_id)
    lang = lang_var.get()
    with progress.open() as service:
        summaries = service.status()
        running = service.current_session()
        zone = ZoneInfo(viewer.user.timezone) if viewer.user.timezone else state.settings.timezone
        now = state.local_now()
        calendar_now = now.astimezone(zone)
        stats = dashboard(
            service,
            now=now,
            calendar_now=calendar_now,
            summaries=summaries,
            include_details=False,
        )
    today = calendar_now.date()
    first_day = today - timedelta(days=today.weekday() + 11 * 7)
    calendar = [
        first_day + timedelta(days=offset) for offset in range((today - first_day).days + 1)
    ]
    return Status(
        open_session=StudySession.of(running) if running else None,
        lessons=[
            LessonState.of(s, lang)
            for s in summaries
            if course_id is None or s.course.id == course_id
        ],
        stages=[StageStat.of(s, lang) for s in stats.stages],
        week=WeekStat.of(stats.week),
        streak_days=stats.streak_days,
        due_cards=stats.due_today,
        study_calendar=[
            StudyCalendarDay(day=day, count=stats.activity.get(day, 0)) for day in calendar
        ],
    )


@router.get("/study-calendar", response_model=StudyCalendar)
def get_study_calendar(progress: Progress, state: State, viewer: CurrentPrincipal) -> StudyCalendar:
    """One year of study days and the current streak in the reader's time zone."""
    zone = ZoneInfo(viewer.user.timezone) if viewer.user.timezone else state.settings.timezone
    now = state.local_now().astimezone(zone)
    today = now.date()
    with progress.open() as service:
        counts = activity_counts(
            service.store.list_sessions(service.user_id),
            (summary.progress for summary in service.status()),
            now,
        )
    days = [today - timedelta(days=offset) for offset in range(364, -1, -1)]
    return StudyCalendar(
        days=[StudyCalendarDay(day=day, count=counts.get(day, 0)) for day in days],
        streak_days=streak(set(counts), today),
    )


@router.get("/next", response_model=list[NextLesson])
def get_next(
    index: Index,
    progress: Progress,
    course_id: CourseFilter = None,
    n: Annotated[int, Query(ge=1, le=10, description="How many to return.")] = 3,
    goal: Annotated[
        str | None,
        Query(
            max_length=100,
            description="A goal id or a lesson id: only lessons on the path to it are returned.",
        ),
    ] = None,
) -> list[NextLesson]:
    """Lessons whose prerequisites are done: in-progress first, then teaching order.

    With ``goal``, the answer stays on that learning path (404 when it names neither a goal
    nor a lesson).
    """
    if course_id is not None:
        index.course(course_id)
    within = None
    if goal is not None:
        try:
            within = resolve_path(index.courses, goal)[1].lesson_ids
        except PathError as exc:
            raise HTTPException(404, str(exc)) from None
    with progress.open() as service:
        lessons = service.next_lessons(course_id, limit=n, within=within)
    return [NextLesson.of(s, lang_var.get()) for s in lessons]


@router.get("/lessons", response_model=list[LessonProgress])
def list_lesson_progress(progress: Progress) -> list[LessonProgress]:
    """Progress of every lesson in teaching order (``not_started`` when never touched)."""
    with progress.open() as service:
        return [s.progress for s in service.status()]


@router.get("/lessons/{lesson_id}", response_model=LessonProgress)
def get_lesson_progress(lesson_id: str, index: Index, progress: Progress) -> LessonProgress:
    """Progress of one lesson."""
    index.lesson(lesson_id)
    with progress.open() as service:
        return service.lesson_progress(lesson_id)


@router.post("/start", response_model=StudySession, status_code=status.HTTP_201_CREATED)
def start(body: StartRequest, index: Index, progress: Progress) -> StudySession:
    """Start a study timer (one at a time; 409 if one is running)."""
    index.lesson(body.lesson_id)
    with progress.open() as service:
        return StudySession.of(service.start(body.lesson_id))


@router.post("/stop", response_model=StudySession)
def stop(progress: Progress, body: StopRequest | None = None) -> StudySession:
    """Stop the running timer and add its time; ``discard`` drops it (409 if none runs)."""
    body = body or StopRequest()
    with progress.open() as service:
        session, seconds = service.stop(body.note, discard=body.discard)
    return StudySession.of(session, seconds)


@router.post("/log", response_model=StudySession, status_code=status.HTTP_201_CREATED)
def log(body: LogRequest, index: Index, progress: Progress) -> StudySession:
    """Record study time manually: a session of ``minutes`` ending now."""
    index.lesson(body.lesson_id)
    with progress.open() as service:
        return StudySession.of(service.log(body.lesson_id, body.minutes, body.note))


@router.post("/done", response_model=DoneResult)
def done(body: DoneRequest, index: Index, progress: Progress) -> DoneResult:
    """Mark a lesson done (stops its running timer).

    ``unlocked_lesson_ids`` names the lessons whose last unfinished prerequisite was this one,
    so they are now next in the recommended order. They were never blocked (ADR 0015).
    """
    index.lesson(body.lesson_id)
    with progress.open() as service:
        saved, now_recommended = service.done(
            body.lesson_id, understanding=body.understanding, note=body.note
        )
    return DoneResult(progress=saved, unlocked_lesson_ids=[les.id for les in now_recommended])


@router.post("/undone", response_model=LessonProgress)
def undone(body: StartRequest, index: Index, progress: Progress) -> LessonProgress:
    """Take back a completion made by mistake: the lesson is in progress again.

    The completion time and the understanding rating are cleared; study time, the note, review
    cards and quiz history stay. 409 when the lesson is not marked done.
    """
    index.lesson(body.lesson_id)
    with progress.open() as service:
        return service.undo_done(body.lesson_id)
