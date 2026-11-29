#!/usr/bin/env python3
"""Announce the site's addresses to the search engines that take IndexNow (ADR 0021).

    RC_INDEXNOW_KEY=<key> python3 scripts/ops/indexnow.py --base-url https://example.org

Reads ``<base>/sitemap.xml``, checks that ``<base>/indexnow-key.txt`` serves the key, and posts
the addresses to the IndexNow endpoint, which passes them on to Bing, Naver, Yandex and the
other participants. Google does not take IndexNow; it needs Search Console.

Standard library only: the deploy host runs it without the project's environment. Nothing but
public page addresses and the key (which the site publishes anyway) leaves the machine.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from urllib.parse import urlsplit

ENDPOINT = "https://api.indexnow.org/indexnow"
KEY_PATH = "/indexnow-key.txt"
KEY_PATTERN = re.compile(r"^[A-Za-z0-9-]{8,128}$")
MAX_URLS = 10_000  # the protocol's limit for one request
USER_AGENT = "rc-indexnow/1"
TIMEOUT = 30


def sitemap_urls(xml: str, host: str) -> list[str]:
    """The ``<loc>`` addresses of a sitemap that belong to ``host``, in order, without repeats."""
    found = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", xml)
    urls = [url.replace("&amp;", "&") for url in found]
    return list(dict.fromkeys(url for url in urls if urlsplit(url).hostname == host))


def payload(base_url: str, key: str, urls: list[str]) -> dict[str, object]:
    """The JSON body IndexNow expects for one host."""
    base = base_url.rstrip("/")
    host = urlsplit(base).hostname
    if not host or urlsplit(base).scheme != "https":
        raise ValueError("the base URL must be an https address")
    if not KEY_PATTERN.match(key):
        raise ValueError("the key must be 8-128 letters, digits or dashes")
    return {
        "host": host,
        "key": key,
        "keyLocation": f"{base}{KEY_PATH}",
        "urlList": urls[:MAX_URLS],
    }


def _get(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})  # noqa: S310
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:  # noqa: S310
        return response.read().decode("utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", required=True, help="the site's public https address")
    parser.add_argument("--dry-run", action="store_true", help="print what would be sent")
    args = parser.parse_args(argv)
    key = os.environ.get("RC_INDEXNOW_KEY", "").strip()
    base = args.base_url.rstrip("/")
    try:
        host = urlsplit(base).hostname or ""
        urls = sitemap_urls(_get(f"{base}/sitemap.xml"), host)
        body = payload(base, key, urls)
        if not urls:
            print("indexnow: the sitemap lists no address; nothing to announce", file=sys.stderr)
            return 1
        if _get(f"{base}{KEY_PATH}").strip() != key:
            print(f"indexnow: {KEY_PATH} does not serve the key", file=sys.stderr)
            return 1
        if args.dry_run:
            print(f"indexnow: would announce {len(urls)} addresses for {host}")
            return 0
        request = urllib.request.Request(  # noqa: S310
            ENDPOINT,
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": USER_AGENT},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:  # noqa: S310
            print(f"indexnow: {len(urls)} addresses announced (HTTP {response.status})")
        return 0
    except (ValueError, urllib.error.URLError, TimeoutError) as error:
        print(f"indexnow: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
