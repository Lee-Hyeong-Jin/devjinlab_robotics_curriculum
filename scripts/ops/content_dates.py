#!/usr/bin/env python3
"""Write ``curriculum/.lastmod.json``: when each content file last changed, from git history.

    python3 scripts/ops/content_dates.py            # write the file
    python3 scripts/ops/content_dates.py --print    # show it instead

Run by ``scripts/ops/deploy_pull.sh`` before the images are built, so the API can tell the
sitemap and the lesson pages when a page really changed (ADR 0022). The image has no git
history, which is why the dates are taken here, on the deploy host, where it exists.

Standard library only. The output holds file paths under ``curriculum/`` and commit dates,
nothing else.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTENT = "curriculum"
OUTPUT = ROOT / CONTENT / ".lastmod.json"
MARK = "@@"


def parse_log(log: str) -> dict[str, str]:
    """``git log --name-only --format=@@%cI`` output -> newest commit date per file.

    The log is newest first, so the first date seen for a path is the one to keep. Paths are
    returned relative to the content directory.
    """
    dates: dict[str, str] = {}
    current = ""
    for line in log.splitlines():
        line = line.strip()
        if line.startswith(MARK):
            current = line[len(MARK) :]
        elif line.startswith(f"{CONTENT}/") and current:
            dates.setdefault(line[len(CONTENT) + 1 :], current)
    return dates


def existing(dates: dict[str, str], root: Path) -> dict[str, str]:
    """Drop files that are no longer there (deleted or renamed since)."""
    return {path: when for path, when in sorted(dates.items()) if (root / CONTENT / path).is_file()}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--print", action="store_true", help="print instead of writing the file")
    args = parser.parse_args(argv)
    try:
        log = subprocess.run(  # noqa: S603
            ["git", "log", "--name-only", f"--format={MARK}%cI", "--", CONTENT],  # noqa: S607
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError) as error:
        print(f"content_dates: could not read the git history: {error}", file=sys.stderr)
        return 1
    files = existing(parse_log(log), ROOT)
    if not files:
        print("content_dates: the history names no content file", file=sys.stderr)
        return 1
    text = json.dumps(
        {"generated": datetime.now(UTC).isoformat(timespec="seconds"), "files": files},
        ensure_ascii=False,
        indent=1,
    )
    if args.print:
        print(text)
    else:
        OUTPUT.write_text(text + "\n", "utf-8")
        print(f"content_dates: {len(files)} files -> {OUTPUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
