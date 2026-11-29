#!/usr/bin/env python3
"""Check what a search engine sees on a deployed site. Exits 1 when a critical check fails.

    python3 scripts/ops/seo_audit.py --base-url https://example.org
    python3 scripts/ops/seo_audit.py --base-url https://example.org --json report.json

It fetches the pages a crawler starts from as a browser, as Googlebot, and with English and
Korean ``Accept-Language``, without cookies and without running scripts, and checks the raw
HTML: status, redirects, robots directives, canonical, hreflang, title, h1, the language of the
text, robots.txt and the sitemap. Standard library only, so the deploy host can run it.

The checks are the ones whose failure removes a site from search results. They say nothing
about ranking, which only the search engine's own console reports.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.error
import urllib.request
import urllib.robotparser
import xml.dom.minidom
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

BROWSER = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0 Safari/537.36"
)
GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
VARIANTS: dict[str, dict[str, str]] = {
    "browser": {"User-Agent": BROWSER, "Accept-Language": "en-US,en;q=0.9"},
    "googlebot": {"User-Agent": GOOGLEBOT},
    "accept-en": {"User-Agent": BROWSER, "Accept-Language": "en"},
    "accept-ko": {"User-Agent": BROWSER, "Accept-Language": "ko-KR,ko;q=0.9"},
}
# Pages that must be indexable, with a phrase their English text has to contain.
LANDING: dict[str, str] = {
    "/": "learn robotics",
    "/guide": "how to learn robotics",
    "/roadmap": "roadmap",
    "/tutorials": "robotics tutorials",
}
PRIVATE = ("/login", "/signup", "/profile", "/review", "/reports", "/search")
HANGUL = re.compile(r"[가-힣]")
TIMEOUT = 30


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: object, **kwargs: object) -> None:  # type: ignore[override]
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


@dataclass
class Page:
    """What one request returned, reduced to what a crawler reads."""

    url: str
    status: int
    headers: dict[str, str]
    title: str = ""
    description: str = ""
    robots: str = ""
    canonical: str = ""
    html_lang: str = ""
    h1: list[str] = field(default_factory=list)
    hreflang: dict[str, str] = field(default_factory=dict)
    links: list[str] = field(default_factory=list)
    text: str = ""
    head_has_title: bool = False
    json_ld: list[str] = field(default_factory=list)


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.page: dict[str, object] = {"h1": [], "hreflang": {}, "links": [], "json_ld": []}
        self._stack: list[str] = []
        self._buffer: list[str] = []
        self._text: list[str] = []
        self._in_head = False
        self._capture = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {key: value or "" for key, value in attrs}
        if tag == "html":
            self.page["html_lang"] = a.get("lang", "")
        elif tag == "head":
            self._in_head = True
        elif tag == "meta" and a.get("name") in {"robots", "description"}:
            self.page.setdefault(a["name"], a.get("content", ""))
        elif tag == "link" and a.get("rel") == "canonical":
            self.page.setdefault("canonical", a.get("href", ""))
        elif tag == "link" and a.get("rel") == "alternate" and a.get("hreflang"):
            self.page["hreflang"][a["hreflang"]] = a.get("href", "")  # type: ignore[index]
        elif tag == "a" and a.get("href"):
            self.page["links"].append(a["href"])  # type: ignore[union-attr]
        if tag in {"title", "h1"} or (tag == "script" and a.get("type") == "application/ld+json"):
            self._capture, self._buffer = ("json_ld" if tag == "script" else tag), []
            if tag == "title" and self._in_head:
                self.page["head_has_title"] = True
        self._stack.append(tag)

    def handle_endtag(self, tag: str) -> None:
        if tag == "head":
            self._in_head = False
        if self._capture and tag in {"title", "h1", "script"}:
            value = "".join(self._buffer).strip()
            if self._capture == "title":
                self.page.setdefault("title", value)
            else:
                self.page[self._capture].append(value)  # type: ignore[union-attr]
            self._capture = ""
        while self._stack and self._stack.pop() != tag:
            pass

    def handle_data(self, data: str) -> None:
        if self._capture:
            self._buffer.append(data)
        if not self._stack or self._stack[-1] not in {"script", "style", "template"}:
            self._text.append(data)

    def text(self) -> str:
        return re.sub(r"\s+", " ", " ".join(self._text)).strip()


def fetch(url: str, headers: dict[str, str]) -> Page:
    """One GET without cookies and without following redirects."""
    request = urllib.request.Request(url, headers=headers)  # noqa: S310
    try:
        with _OPENER.open(request, timeout=TIMEOUT) as response:
            status, raw, head = response.status, response.read(), dict(response.headers.items())
    except urllib.error.HTTPError as error:
        status, raw, head = error.code, error.read(), dict(error.headers.items())
    lowered = {key.lower(): value for key, value in head.items()}
    page = Page(url=url, status=status, headers=lowered)
    if "html" in lowered.get("content-type", ""):
        reader = _Reader()
        reader.feed(raw.decode("utf-8", "replace"))
        for key, value in reader.page.items():
            setattr(page, key, value)
        page.text = reader.text()
    else:
        page.text = raw.decode("utf-8", "replace")
    return page


def check_landing(base: str, path: str, phrase: str) -> tuple[list[str], dict[str, object]]:
    """Problems of one landing page across the request variants, and the evidence."""
    problems: list[str] = []
    seen: dict[str, object] = {}
    reference: Page | None = None
    canonical = base + ("" if path == "/" else path)
    for name, headers in VARIANTS.items():
        page = fetch(base + path, headers)
        seen[name] = {
            "status": page.status,
            "title": page.title,
            "robots": page.robots,
            "canonical": page.canonical,
            "html_lang": page.html_lang,
            "h1": page.h1,
            "words": len(page.text.split()),
            "hangul": len(HANGUL.findall(page.text)),
            "x_robots_tag": page.headers.get("x-robots-tag", ""),
            "location": page.headers.get("location", ""),
            "title_in_head": page.head_has_title,
        }
        where = f"{path} [{name}]"
        if page.status != 200:
            problems.append(f"{where}: status {page.status} (expected 200, no redirect)")
            continue
        if "noindex" in page.robots or "noindex" in page.headers.get("x-robots-tag", ""):
            problems.append(f"{where}: noindex")
        if page.canonical.rstrip("/") != canonical.rstrip("/"):
            problems.append(f"{where}: canonical is '{page.canonical}', expected '{canonical}'")
        if not page.title:
            problems.append(f"{where}: no <title>")
        if len(page.h1) != 1:
            problems.append(f"{where}: {len(page.h1)} <h1> elements")
        if page.html_lang != "en":
            problems.append(f"{where}: <html lang='{page.html_lang}'>, expected 'en'")
        if phrase not in page.text.lower():
            problems.append(f"{where}: the text does not contain '{phrase}'")
        if len(page.text.split()) < 150:
            problems.append(f"{where}: only {len(page.text.split())} words of server-rendered text")
        if len(HANGUL.findall(page.text)) > 40:
            problems.append(f"{where}: Korean text on the English address")
        expected = {"en": canonical, "x-default": canonical}
        for lang, target in expected.items():
            if page.hreflang.get(lang, "").rstrip("/") != target.rstrip("/"):
                problems.append(f"{where}: hreflang {lang} is '{page.hreflang.get(lang)}'")
        if "lang=ko" not in page.hreflang.get("ko", ""):
            problems.append(f"{where}: hreflang ko is '{page.hreflang.get('ko')}'")
        for block in page.json_ld:
            try:
                json.loads(block)
            except ValueError:
                problems.append(f"{where}: structured data does not parse")
        if not page.head_has_title:
            # A canonical or robots tag outside <head> is ignored by search engines.
            problems.append(f"{where}: <title> is not inside <head>")
        if reference is None:
            reference = page
        elif (page.title, page.canonical, page.html_lang) != (
            reference.title,
            reference.canonical,
            reference.html_lang,
        ):
            problems.append(f"{where}: differs from what a browser gets (title/canonical/lang)")
    # The Korean alternate must be Korean and point back.
    korean = fetch(f"{base}{path}?lang=ko", VARIANTS["googlebot"])
    seen["ko"] = {"status": korean.status, "title": korean.title, "canonical": korean.canonical}
    if korean.status != 200 or korean.html_lang != "ko" or len(HANGUL.findall(korean.text)) < 40:
        problems.append(f"{path}?lang=ko: not a Korean page (status {korean.status})")
    elif korean.hreflang.get("en", "").rstrip("/") != canonical.rstrip("/"):
        problems.append(f"{path}?lang=ko: hreflang en does not point back to the English page")
    elif "lang=ko" not in korean.canonical:
        problems.append(f"{path}?lang=ko: canonical is '{korean.canonical}'")
    return problems, seen


def check_site(base: str) -> tuple[list[str], dict[str, object]]:
    problems: list[str] = []
    evidence: dict[str, object] = {}
    # robots.txt
    robots = fetch(f"{base}/robots.txt", VARIANTS["googlebot"])
    parser = urllib.robotparser.RobotFileParser()
    parser.parse(robots.text.splitlines())
    if robots.status != 200:
        problems.append(f"/robots.txt: status {robots.status}")
    for path in LANDING:
        if not parser.can_fetch("Googlebot", base + path):
            problems.append(f"/robots.txt blocks {path}")
    if "sitemap:" not in robots.text.lower():
        problems.append("/robots.txt names no sitemap")
    # sitemap
    sitemap = fetch(f"{base}/sitemap.xml", VARIANTS["googlebot"])
    locs: list[str] = []
    try:
        document = xml.dom.minidom.parseString(sitemap.text)  # noqa: S318 - our own sitemap
        locs = [node.firstChild.data for node in document.getElementsByTagName("loc")]  # type: ignore[union-attr]
    except Exception as error:  # noqa: BLE001 - any parse failure is the finding
        problems.append(f"/sitemap.xml is not well-formed XML: {error}")
    if sitemap.status != 200:
        problems.append(f"/sitemap.xml: status {sitemap.status}")
    if locs:
        if len(set(locs)) != len(locs):
            problems.append("/sitemap.xml lists an address twice")
        host = urlsplit(base).hostname
        if any(urlsplit(loc).hostname != host for loc in locs):
            problems.append("/sitemap.xml lists an address on another host")
        for path in LANDING:
            if (base + ("/" if path == "/" else path)) not in locs and base + path not in locs:
                problems.append(f"/sitemap.xml does not list {path}")
        if any(urlsplit(loc).path.startswith(PRIVATE) for loc in locs):
            problems.append("/sitemap.xml lists a private page")
        sample = locs[:: max(1, len(locs) // 12)][:12]
        for loc in sample:
            page = fetch(loc, VARIANTS["googlebot"])
            if page.status != 200 or "noindex" in page.robots:
                problems.append(
                    f"sitemap entry {loc}: status {page.status}, robots '{page.robots}'"
                )
    evidence["sitemap"] = {"status": sitemap.status, "entries": len(locs)}
    # landing pages
    internal: set[str] = set()
    for path, phrase in LANDING.items():
        found, seen = check_landing(base, path, phrase)
        problems += found
        evidence[path] = seen
        page = fetch(base + path, VARIANTS["googlebot"])
        internal |= {
            urljoin(base + path, href).split("#")[0]
            for href in page.links
            if urlsplit(urljoin(base + path, href)).hostname == urlsplit(base).hostname
        }
    # internal links of the landing pages resolve
    broken = []
    for link in sorted(internal):
        if urlsplit(link).path.startswith(("/api/", "/_next/")):
            continue
        status = fetch(link, VARIANTS["googlebot"]).status
        if status >= 400:
            broken.append(f"{link} -> {status}")
    problems += [f"broken internal link: {item}" for item in broken]
    evidence["internal_links_checked"] = len(internal)
    # private pages stay out, a missing page is a real 404, http redirects once
    for path in PRIVATE:
        page = fetch(base + path, VARIANTS["googlebot"])
        if page.status == 200 and "noindex" not in page.robots:
            problems.append(f"{path}: a private page is indexable")
    missing = fetch(f"{base}/modules/no-such-module-for-the-audit", VARIANTS["googlebot"])
    if missing.status != 404:
        problems.append(f"a missing page answers {missing.status}, not 404 (soft 404)")
    # the retired English addresses lead to the canonical one
    for path in ("/?lang=en", "/guide?lang=en"):
        old = fetch(base + path, VARIANTS["googlebot"])
        target = base + ("/" if path.startswith("/?") else "/guide")
        evidence[path] = {
            "status": old.status,
            "location": old.headers.get("location", ""),
            "canonical": old.canonical,
        }
        if old.status in (301, 308):
            if urljoin(base, old.headers.get("location", "")).rstrip("/") != target.rstrip("/"):
                problems.append(f"{path}: redirects to '{old.headers.get('location')}'")
        elif old.status != 200 or old.canonical.rstrip("/") != target.rstrip("/"):
            problems.append(f"{path}: status {old.status}, canonical '{old.canonical}'")
    return problems, evidence


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--json", help="write the evidence to this file")
    args = parser.parse_args(argv)
    base = args.base_url.rstrip("/")
    try:
        problems, evidence = check_site(base)
    except (urllib.error.URLError, TimeoutError) as error:
        print(f"seo_audit: could not reach {base}: {error}", file=sys.stderr)
        return 1
    if args.json:
        with open(args.json, "w", encoding="utf-8") as handle:
            json.dump(
                {"base": base, "problems": problems, "evidence": evidence},
                handle,
                indent=1,
                ensure_ascii=False,
            )
    for problem in problems:
        print(f"FAIL {problem}")
    print(f"seo_audit: {len(problems)} problem(s) on {base}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
