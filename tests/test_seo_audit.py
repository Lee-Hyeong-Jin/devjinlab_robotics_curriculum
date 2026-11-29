"""The crawler's-eye audit a deploy and CI run (`scripts/ops/seo_audit.py`).

The script is the guard against the regressions that remove a site from search results, so
these tests feed it pages with exactly those defects and check that each one is reported.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://example.org"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("seo_audit", ROOT / "scripts/ops/seo_audit.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["seo_audit"] = module
    spec.loader.exec_module(module)
    return module


audit = _load()
WORDS = " ".join(["robotics"] * 200)


def html(
    *,
    lang: str = "en",
    robots: str = "index, follow",
    canonical: str = f"{BASE}/guide",
    title: str = "How to Learn Robotics",
    h1: str = "<h1>How to learn robotics</h1>",
    body: str = WORDS,
    ko: str = f"{BASE}/guide?lang=ko",
) -> str:
    return f"""<!doctype html><html lang="{lang}"><head><title>{title}</title>
<meta name="robots" content="{robots}"><link rel="canonical" href="{canonical}">
<link rel="alternate" hreflang="en" href="{BASE}/guide">
<link rel="alternate" hreflang="x-default" href="{BASE}/guide">
<link rel="alternate" hreflang="ko" href="{ko}">
<script type="application/ld+json">{{"@type": "Article"}}</script></head>
<body>{h1}<p>how to learn robotics {body}</p><a href="/roadmap">Roadmap</a></body></html>"""


KOREAN = html(
    lang="ko",
    canonical=f"{BASE}/guide?lang=ko",
    title="로보틱스 공부 방법",
    body="로보틱스를 처음부터 배우는 방법을 순서대로 안내합니다 " * 10,
)


def serve(monkeypatch: pytest.MonkeyPatch, english: str, korean: str = KOREAN) -> None:
    def fake_fetch(url: str, headers: dict[str, str]) -> object:
        text = korean if "lang=ko" in url else english
        page = audit.Page(url=url, status=200, headers={"content-type": "text/html"})
        reader = audit._Reader()
        reader.feed(text)
        for key, value in reader.page.items():
            setattr(page, key, value)
        page.text = reader.text()
        return page

    monkeypatch.setattr(audit, "fetch", fake_fetch)


def problems(monkeypatch: pytest.MonkeyPatch, english: str, korean: str = KOREAN) -> list[str]:
    serve(monkeypatch, english, korean)
    found, _evidence = audit.check_landing(BASE, "/guide", "how to learn robotics")
    return found


def test_a_healthy_page_has_no_problem(monkeypatch: pytest.MonkeyPatch) -> None:
    assert problems(monkeypatch, html()) == []


@pytest.mark.parametrize(
    ("page", "expected"),
    [
        (html(robots="noindex, nofollow"), "noindex"),
        (html(canonical=f"{BASE}/"), "canonical is"),
        (html(title=""), "no <title>"),
        (html(h1=""), "0 <h1> elements"),
        (html(h1="<h1>a</h1><h1>b</h1>"), "2 <h1> elements"),
        (html(lang="ko"), "<html lang='ko'>"),
        (html(body="short"), "words of server-rendered text"),
        (
            html(body=WORDS + " 한국어 본문이 영어 주소에 섞여 나온다 " * 10),
            "Korean text on the English",
        ),
        (html(ko=f"{BASE}/guide"), "hreflang ko"),
    ],
)
def test_each_regression_that_drops_a_page_from_search_is_reported(
    monkeypatch: pytest.MonkeyPatch, page: str, expected: str
) -> None:
    found = problems(monkeypatch, page)
    assert any(expected in problem for problem in found), found


def test_a_korean_alternate_that_is_not_korean_is_reported(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    found = problems(monkeypatch, html(), korean=html())
    assert any("?lang=ko: not a Korean page" in problem for problem in found), found


def test_the_reader_tells_a_title_in_the_head_from_one_streamed_into_the_body() -> None:
    reader = audit._Reader()
    reader.feed("<html><head></head><body><title>Late</title><h1>x</h1></body></html>")
    assert reader.page["title"] == "Late"
    assert not reader.page.get("head_has_title")
