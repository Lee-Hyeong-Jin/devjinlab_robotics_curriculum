"""When each lesson and module last changed, for sitemaps and "last updated" (ADR 0022).

The dates are not in the content: they come from the repository's history and are written by
``scripts/ops/content_dates.py`` into ``<curriculum>/.lastmod.json`` when a deployment is
built. Without that file (a development checkout, a test) nothing has a date, and callers
leave the date out rather than invent one.

Pure functions over the loaded content and the parsed file.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime
from pathlib import Path

from robotics_curriculum.content.models import Course, Lesson, Module

logger = logging.getLogger(__name__)

DATES_FILENAME = ".lastmod.json"


def load_dates(curriculum_dir: Path) -> dict[str, datetime]:
    """Read ``.lastmod.json``: file path relative to the curriculum root -> last change.

    A missing or unreadable file yields ``{}``; an entry that is not a path with a timezone-aware
    ISO date is skipped. The file is produced by our own script, but it is still input.
    """
    file = curriculum_dir / DATES_FILENAME
    try:
        raw = json.loads(file.read_text("utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        logger.warning("could not read the content dates file")
        return {}
    entries = raw.get("files") if isinstance(raw, dict) else None
    if not isinstance(entries, dict):
        return {}
    dates: dict[str, datetime] = {}
    for path, value in entries.items():
        if not isinstance(path, str) or not isinstance(value, str):
            continue
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            continue
        if parsed.tzinfo is not None:
            dates[path] = parsed
    return dates


def _latest(values: list[datetime]) -> datetime | None:
    return max(values) if values else None


def lesson_updated(
    lesson: Lesson, dates: dict[str, datetime], curriculum_dir: Path
) -> datetime | None:
    """The last change to any file of the lesson: its text, its translations, its figures."""
    if lesson.path is None:
        return None
    try:
        directory = lesson.path.parent.resolve().relative_to(curriculum_dir.resolve()).as_posix()
    except ValueError:
        return None
    stem = lesson.path.name.split(".", 1)[0]
    own = f"{directory}/{stem}."
    figures = f"{directory}/figures/{stem}-"
    return _latest(
        [when for path, when in dates.items() if path.startswith(own) or path.startswith(figures)]
    )


def module_updated(
    module: Module, dates: dict[str, datetime], curriculum_dir: Path
) -> datetime | None:
    """The last change to the module's own text or to any of its lessons."""
    found = [
        when
        for lesson in module.lessons
        if (when := lesson_updated(lesson, dates, curriculum_dir)) is not None
    ]
    if module.path is not None:
        try:
            directory = module.path.resolve().relative_to(curriculum_dir.resolve()).as_posix()
        except ValueError:
            directory = None
        if directory is not None:
            found += [
                when for path, when in dates.items() if path.startswith(f"{directory}/module.")
            ]
    return _latest(found)


def course_updated(
    course: Course, dates: dict[str, datetime], curriculum_dir: Path
) -> datetime | None:
    """The last change to anything in the course."""
    return _latest(
        [
            when
            for module in course.modules
            if (when := module_updated(module, dates, curriculum_dir)) is not None
        ]
    )
