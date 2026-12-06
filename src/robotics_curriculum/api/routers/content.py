"""Read-only curriculum content: courses, modules, lessons, resources, and the roadmap
(the content tree with the caller's lesson states)."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from robotics_curriculum.api.deps import (
    Index,
    Progress,
    State,
    allow_public_read,
    get_principal,
)
from robotics_curriculum.api.log import lang_var
from robotics_curriculum.api.problems import problem_responses
from robotics_curriculum.api.schemas import (
    ContentDates,
    Course,
    CourseSummary,
    GoalPath,
    Lesson,
    LessonName,
    LessonProblem,
    LessonReview,
    LessonSummary,
    Module,
    ModuleSummary,
    Paper,
    Resource,
    ResourceRef,
    Roadmap,
    SearchHit,
    Stage,
)
from robotics_curriculum.content import Course as CourseModel
from robotics_curriculum.content import Lesson as LessonModel
from robotics_curriculum.content import ResourceKind, level_label
from robotics_curriculum.content.dates import (
    course_updated,
    lesson_updated,
    load_dates,
    module_updated,
)
from robotics_curriculum.content.lesson_blocks import FIGURES_DIRNAME, image_refs
from robotics_curriculum.content.papers import paper_index, resolve_lesson_papers
from robotics_curriculum.content.problem_set import ProblemSetParseError, parse_problem_sets
from robotics_curriculum.content.problem_set import resolve_activity as resolve_problem_activity
from robotics_curriculum.content.search import search
from robotics_curriculum.content.sections import extract_study_guide

# Anonymous readers may GET these when RC_PUBLIC_CONTENT=1 (ADR 0016); `/roadmap` opts back
# out below, because it carries the caller's own progress.
CURRICULUM_DIRNAME = "curriculum"
"""Where the content lives in the repository; the prefix of every `source_path`."""

router = APIRouter(
    dependencies=[Depends(allow_public_read)],
    prefix="/api/v1",
    tags=["content"],
    responses=problem_responses(503),
)


def _summary(course: CourseModel) -> CourseSummary:
    return CourseSummary.of(course, lang_var.get())


@router.get("/courses", response_model=list[CourseSummary])
def list_courses(index: Index) -> list[CourseSummary]:
    """Every course in the curriculum, with its text in the requested language."""
    return [_summary(course) for course in index.courses]


@router.get("/courses/{course_id}", response_model=Course, responses=problem_responses(404))
def get_course(course_id: str, index: Index) -> Course:
    """One course with its modules grouped by level (consecutive modules of one level)."""
    course = index.course(course_id)
    lang = lang_var.get()
    stages: list[Stage] = []
    for module in course.modules:
        if not stages or stages[-1].level != module.level:
            label = level_label(module.level, lang) if module.level else None
            stages.append(Stage(level=module.level, level_label=label, modules=[]))
        stages[-1].modules.append(ModuleSummary.of(course, module, lang))
    return Course(
        **_summary(course).model_dump(),
        stages=stages,
        goals=[GoalPath.of(course, goal, lang) for goal in course.goals],
    )


@router.get("/content/lesson-names", response_model=dict[str, LessonName])
def get_lesson_names(index: Index) -> dict[str, LessonName]:
    """Localized lesson titles and links for screens that only receive lesson IDs."""
    lang = lang_var.get()
    return {
        lesson.id: LessonName(title=lesson.localized(lang).title, module_id=module.id)
        for course in index.courses
        for module in course.modules
        for lesson in module.lessons
    }


@router.get("/content/lastmod", response_model=ContentDates)
def get_content_dates(index: Index, state: State) -> ContentDates:
    """When each course, module and lesson last changed (ADR 0022).

    The dates come from the repository's history, recorded when the deployment was built. A
    deployment without that record answers with empty maps: a page then simply has no date,
    which is better than a made-up one. A sitemap reads this in one request.
    """
    root = state.settings.curriculum_dir
    dates = load_dates(root)
    lessons: dict[str, datetime] = {}
    modules: dict[str, datetime] = {}
    courses: dict[str, datetime] = {}
    if dates:
        for course in index.courses:
            if (when := course_updated(course, dates, root)) is not None:
                courses[course.id] = when
            for module in course.modules:
                if (when := module_updated(module, dates, root)) is not None:
                    modules[module.id] = when
                for lesson in module.lessons:
                    if (when := lesson_updated(lesson, dates, root)) is not None:
                        lessons[lesson.id] = when
    return ContentDates(
        courses=courses,
        modules=modules,
        lessons=lessons,
        latest=max(courses.values(), default=None),
    )


@router.get("/modules/{module_id}", response_model=Module, responses=problem_responses(404))
def get_module(module_id: str, index: Index) -> Module:
    """One module with its lessons in teaching order."""
    entry = index.module(module_id)
    course, module = entry.course, entry.module
    lang = lang_var.get()
    return Module(
        **ModuleSummary.of(course, module, lang).model_dump(),
        lessons=[LessonSummary.of(course, module, les, lang) for les in module.lessons],
    )


@router.get("/lessons/{lesson_id}", response_model=Lesson, responses=problem_responses(404))
def get_lesson(lesson_id: str, index: Index, state: State) -> Lesson:
    """Lesson metadata, Markdown body, resources, and the study-method section.

    ``Accept-Language`` picks a translation (``<lesson>.<lang>.md``); a lesson without one
    answers in the language it was written in, which ``lang`` in the response states.
    """
    entry = index.lesson(lesson_id)
    lesson = entry.lesson
    text = lesson.localized(lang_var.get())
    order = [les.id for les in entry.course.iter_lessons()]
    pos = order.index(lesson.id)
    return Lesson(
        **LessonSummary.of(entry.course, entry.module, lesson, lang_var.get()).model_dump(),
        objectives=text.objectives,
        activities=text.activities,
        resources=[Resource.model_validate(r.model_dump()) for r in text.resources],
        papers=[
            Paper.of(row)
            for row in resolve_lesson_papers(lesson, paper_index(entry.course), lang_var.get())
        ],
        problems=_problems(lesson),
        body=text.body,
        study_method=extract_study_guide(text.body, text.lang),
        prev_lesson_id=order[pos - 1] if pos > 0 else None,
        next_lesson_id=order[pos + 1] if pos + 1 < len(order) else None,
        review=(
            LessonReview.model_validate(lesson.review.model_dump())
            if lesson.review is not None
            else None
        ),
        source_path=_source_path(lesson, text.lang, state.settings.curriculum_dir),
    )


FIGURE_TYPES = {".svg": "image/svg+xml", ".png": "image/png"}


@router.get(
    "/lessons/{lesson_id}/figures/{name}",
    responses={**problem_responses(404), 200: {"content": {"image/svg+xml": {}, "image/png": {}}}},
    response_class=Response,
)
def get_lesson_figure(lesson_id: str, name: str, index: Index) -> Response:
    """A figure of a lesson: the file ``figures/<name>`` next to the lesson's Markdown.

    Only a file a lesson body actually shows is served — the name has to be one of the
    lesson's own image references (in any language), which also keeps every other file of the
    repository out of reach. Sent as an image with a policy that forbids it to run anything.
    """
    lesson = index.lesson(lesson_id).lesson
    bodies = [lesson.body, *(translation.body for translation in lesson.translations.values())]
    shown = {image.figure_name for body in bodies for image in image_refs(body)}
    if name not in shown or lesson.path is None:
        raise HTTPException(404, f"lesson '{lesson_id}' has no figure '{name}'")
    file = lesson.path.parent / FIGURES_DIRNAME / name
    media_type = FIGURE_TYPES.get(file.suffix)
    if media_type is None or not file.is_file():
        raise HTTPException(404, f"lesson '{lesson_id}' has no figure '{name}'")
    return Response(
        content=file.read_bytes(),
        media_type=media_type,
        headers={
            # An SVG opened on its own is a document: it must not be able to script or fetch.
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    )


def _source_path(lesson: LessonModel, lang: str, curriculum_dir: Path) -> str | None:
    """``curriculum/<course>/<module>/<file>`` for the file behind this answer, if it has one."""
    source = lesson.source_file(lang)
    if source is None:
        return None
    try:
        relative = source.resolve().relative_to(curriculum_dir.resolve())
    except ValueError:
        return None  # not under the curriculum root: nothing a reader could be pointed at
    return (Path(CURRICULUM_DIRNAME) / relative).as_posix()


def _problems(lesson: LessonModel) -> list[LessonProblem]:
    """The lesson's problem set, or ``[]`` when a block does not parse.

    A broken block is a validation error (``rc validate`` rule 13); the API must still answer,
    and the body it returns still holds the block verbatim.
    """
    try:
        sets = parse_problem_sets(lesson)
    except ProblemSetParseError:
        return []
    return [
        LessonProblem(**problem.model_dump(), activity_id=resolve_problem_activity(block, lesson))
        for block in sets.blocks
        for problem in block.problems
    ]


@router.get("/resources", response_model=list[ResourceRef], responses=problem_responses(404))
def list_resources(
    index: Index,
    module_id: Annotated[str | None, Query(description="Only this module.")] = None,
    lesson_id: Annotated[str | None, Query(description="Only this lesson.")] = None,
    kind: Annotated[ResourceKind | None, Query(description="Only this kind.")] = None,
) -> list[ResourceRef]:
    """Resources of every lesson in teaching order, merged by (title, url)."""
    # Unknown ids are a 404 rather than an empty list.
    if module_id is not None:
        index.module(module_id)
    if lesson_id is not None:
        index.lesson(lesson_id)
    lang = lang_var.get()
    merged: dict[tuple[str, str | None], ResourceRef] = {}
    for course in index.courses:
        for module in course.modules:
            if module_id is not None and module.id != module_id:
                continue
            for lesson in module.lessons:
                if lesson_id is not None and lesson.id != lesson_id:
                    continue
                for res in lesson.localized_resources(lang):
                    if kind is not None and (res.kind or ResourceKind.OTHER) is not kind:
                        continue
                    key = (res.title, res.url)
                    if key not in merged:
                        merged[key] = ResourceRef(**res.model_dump(), lesson_ids=[])
                    if lesson.id not in merged[key].lesson_ids:
                        merged[key].lesson_ids.append(lesson.id)
    return list(merged.values())


@router.get("/search", response_model=list[SearchHit], responses=problem_responses(422))
def search_content(
    index: Index,
    q: Annotated[str, Query(min_length=2, max_length=200, description="Words to find.")],
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
) -> list[SearchHit]:
    """Search lessons (title, summary, objectives, tags) and their resources (title, note).

    Every word must match; title matches rank first, then tags, then other text.
    """
    return [
        SearchHit(kind=h.kind, id=h.id, title=h.title, snippet=h.snippet, lesson_id=h.lesson_id)
        for h in search(index.courses, q, limit=limit, lang=lang_var.get())
    ]


@router.get(
    "/roadmap",
    response_model=Roadmap,
    responses=problem_responses(404),
    dependencies=[Depends(get_principal)],
)
def get_roadmap(
    index: Index,
    progress: Progress,
    course_id: Annotated[str | None, Query(alias="course", description="Only this course.")] = None,
) -> Roadmap:
    """Level -> module -> lesson tree with the caller's states (``rc roadmap``).

    Lesson state: done, in_progress or available. Module state: done if every lesson is done,
    in_progress if any is started or done, else available. Progress values are fractions (0-1).
    Nothing is ever `locked` — lessons are not gated on finishing other lessons (ADR 0015);
    the value stays in the enum so an existing client keeps parsing.
    """
    if course_id is not None:
        index.course(course_id)
    with progress.open() as service:
        summaries = service.status(course_id)
    return Roadmap.of(summaries, lang_var.get())
