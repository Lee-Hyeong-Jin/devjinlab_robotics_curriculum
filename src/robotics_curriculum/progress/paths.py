"""Default local paths shared by the CLI, progress factory and service."""

from __future__ import annotations

import os
from pathlib import Path

DATA_DIR_ENV = "RC_DATA_DIR"
DATA_DIR_NAME = ".rc"


def find_repo_root(start: Path | None = None) -> Path:
    """Nearest ancestor of ``start`` (default cwd) holding ``.git`` or ``pyproject.toml``."""
    here = (start or Path.cwd()).resolve()
    for candidate in (here, *here.parents):
        if (candidate / ".git").exists() or (candidate / "pyproject.toml").is_file():
            return candidate
    return here


def default_data_dir() -> Path:
    """``$RC_DATA_DIR`` if set, else ``<repo>/.rc``."""
    env = os.environ.get(DATA_DIR_ENV)
    return Path(env) if env else find_repo_root() / DATA_DIR_NAME


def default_curriculum_dir() -> Path:
    return find_repo_root() / "curriculum"
