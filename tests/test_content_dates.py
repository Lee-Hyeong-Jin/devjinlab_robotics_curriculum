"""Content dates: from git history to the API (ADR 0022)."""

from __future__ import annotations

import importlib.util
import json
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path
from types import ModuleType

from fastapi.testclient import TestClient

from robotics_curriculum.api.app import create_app
from robotics_curriculum.api.settings import Settings
from robotics_curriculum.content import load_course
from robotics_curriculum.content.dates import (
    DATES_FILENAME,
    course_updated,
    lesson_updated,
    load_dates,
    module_updated,
)

ROOT = Path(__file__).resolve().parents[1]
CURRICULUM = ROOT / "curriculum"
EXPERT = "robotics-expert"
M1 = f"{EXPERT}/m1-math-physics"


def _script() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "content_dates", ROOT / "scripts/ops/content_dates.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["content_dates"] = module
    spec.loader.exec_module(module)
    return module


def _write(root: Path, files: dict[str, str]) -> None:
    (root / DATES_FILENAME).write_text(json.dumps({"files": files}), "utf-8")


def test_the_log_parser_keeps_the_newest_date_of_each_content_file(tmp_path: Path) -> None:
    script = _script()
    log = """@@2026-11-28T15:00:00+09:00

curriculum/a/x.md
README.md

@@2026-11-20T10:00:00+09:00
curriculum/a/x.md
curriculum/a/gone.md
"""
    dates = script.parse_log(log)
    assert dates == {
        "a/x.md": "2026-11-28T15:00:00+09:00",
        "a/gone.md": "2026-11-20T10:00:00+09:00",
    }
    (tmp_path / "curriculum" / "a").mkdir(parents=True)
    (tmp_path / "curriculum" / "a" / "x.md").write_text("x", "utf-8")
    assert script.existing(dates, tmp_path) == {"a/x.md": "2026-11-28T15:00:00+09:00"}


def test_a_missing_or_malformed_record_means_no_dates(tmp_path: Path) -> None:
    assert load_dates(tmp_path) == {}
    (tmp_path / DATES_FILENAME).write_text("not json", "utf-8")
    assert load_dates(tmp_path) == {}
    _write(
        tmp_path, {"a.md": "2026-11-28T15:00:00+09:00", "b.md": "yesterday", "c.md": "2026-11-28"}
    )
    # An unparsable date and one without a timezone are skipped, not guessed.
    assert list(load_dates(tmp_path)) == ["a.md"]


def test_a_lesson_is_as_new_as_its_newest_file_and_a_module_as_its_newest_lesson() -> None:
    course = load_course(CURRICULUM / EXPERT)
    module = next(m for m in course.modules if m.id == "m1-math-physics")
    lesson = next(x for x in module.lessons if x.id == "m1-vectors-matrices")
    other = next(x for x in module.lessons if x.id == "m1-coordinate-transforms")

    def at(day: int) -> datetime:
        return datetime(2026, 11, day, tzinfo=UTC)

    dates = {
        f"{M1}/vectors-matrices.md": at(1),
        f"{M1}/vectors-matrices.en.md": at(5),
        f"{M1}/figures/vectors-matrices-order.svg": at(9),
        f"{M1}/coordinate-transforms.md": at(3),
        f"{M1}/module.yaml": at(2),
        f"{EXPERT}/m2-kinematics/dh-parameters.md": at(20),
    }
    assert lesson_updated(lesson, dates, CURRICULUM) == at(9)
    assert lesson_updated(other, dates, CURRICULUM) == at(3)
    assert module_updated(module, dates, CURRICULUM) == at(9)
    assert course_updated(course, dates, CURRICULUM) == at(20)
    assert lesson_updated(lesson, {}, CURRICULUM) is None


def test_the_api_reports_dates_only_when_the_deployment_recorded_them(tmp_path: Path) -> None:
    root = tmp_path / "curriculum"
    shutil.copytree(CURRICULUM / EXPERT, root / EXPERT)

    def client() -> TestClient:
        return TestClient(create_app(Settings(curriculum_dir=root, data_dir=tmp_path / "data")))

    empty = client().get("/api/v1/content/lastmod")
    assert empty.status_code == 200
    assert empty.json() == {"courses": {}, "modules": {}, "lessons": {}, "latest": None}

    _write(root, {f"{M1}/vectors-matrices.en.md": "2026-11-28T15:00:00+09:00"})
    body = client().get("/api/v1/content/lastmod").json()
    assert set(body["lessons"]) == {"m1-vectors-matrices"}
    assert set(body["modules"]) == {"m1-math-physics"}
    assert set(body["courses"]) == {EXPERT}
    assert datetime.fromisoformat(body["latest"]) == datetime.fromisoformat(
        "2026-11-28T15:00:00+09:00"
    )
