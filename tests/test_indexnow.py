"""The IndexNow announcement a deploy sends (ADR 0021): what goes out, and what is refused."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("indexnow", ROOT / "scripts/ops/indexnow.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["indexnow"] = module
    spec.loader.exec_module(module)
    return module


indexnow = _load()
KEY = "0123456789abcdef0123456789abcdef"
SITEMAP = """<?xml version="1.0"?><urlset>
<url><loc>https://example.org/</loc></url>
<url><loc>https://example.org/roadmap?course=x&amp;lang=ko</loc></url>
<url><loc>https://example.org/</loc></url>
<url><loc>https://elsewhere.test/page</loc></url>
</urlset>"""


def test_sitemap_addresses_are_unescaped_deduplicated_and_kept_to_the_host() -> None:
    assert indexnow.sitemap_urls(SITEMAP, "example.org") == [
        "https://example.org/",
        "https://example.org/roadmap?course=x&lang=ko",
    ]


def test_payload_names_the_host_the_key_and_where_the_key_is_served() -> None:
    body = indexnow.payload("https://example.org/", KEY, ["https://example.org/"])
    assert body == {
        "host": "example.org",
        "key": KEY,
        "keyLocation": "https://example.org/indexnow-key.txt",
        "urlList": ["https://example.org/"],
    }


@pytest.mark.parametrize(
    ("base", "key"),
    [("http://example.org", KEY), ("https://example.org", "short"), ("example.org", KEY)],
)
def test_payload_refuses_a_plain_http_site_or_a_malformed_key(base: str, key: str) -> None:
    with pytest.raises(ValueError):
        indexnow.payload(base, key, [])


def test_nothing_is_sent_without_a_usable_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("RC_INDEXNOW_KEY", raising=False)
    monkeypatch.setattr(indexnow, "_get", lambda url: SITEMAP)
    assert indexnow.main(["--base-url", "https://example.org"]) == 1
    assert "key must be" in capsys.readouterr().err


def test_dry_run_checks_the_served_key_and_sends_nothing(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("RC_INDEXNOW_KEY", KEY)
    served = {"key": "something-else-entirely"}

    def fake_get(url: str) -> str:
        return SITEMAP if url.endswith("sitemap.xml") else served["key"]

    monkeypatch.setattr(indexnow, "_get", fake_get)
    assert indexnow.main(["--base-url", "https://example.org", "--dry-run"]) == 1
    assert "does not serve the key" in capsys.readouterr().err
    served["key"] = KEY + "\n"
    assert indexnow.main(["--base-url", "https://example.org", "--dry-run"]) == 0
    assert "would announce 2 addresses for example.org" in capsys.readouterr().out
