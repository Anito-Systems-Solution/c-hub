import json
import os
import subprocess
from pathlib import Path

import pytest
from graph_fixture import SCHEMA_PATH

_FIXED_GIT_ENV = {
    "GIT_AUTHOR_NAME": "chub test",
    "GIT_AUTHOR_EMAIL": "test@chub.invalid",
    "GIT_AUTHOR_DATE": "2025-01-01T00:00:00Z",
    "GIT_COMMITTER_NAME": "chub test",
    "GIT_COMMITTER_EMAIL": "test@chub.invalid",
    "GIT_COMMITTER_DATE": "2025-01-01T00:00:00Z",
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
}


def _git(repo: Path, *args: str) -> str:
    env = {**os.environ, **_FIXED_GIT_ENV}
    return subprocess.run(["git", *args], cwd=repo, env=env, check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def fixed_repo(tmp_path: Path) -> tuple[Path, str]:
    """A git repo with `a.py` and `b.ts` and fixed author, committer and dates, so its HEAD SHA is fixed."""
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "a.py").write_text("def a() -> int:\n    return 1\n")
    (repo / "b.ts").write_text("export const b = 2;\n")
    _git(repo, "init", "-q", "-b", "main")
    _git(repo, "add", "a.py", "b.ts")
    _git(repo, "commit", "-q", "-m", "fixture")
    return repo, _git(repo, "rev-parse", "HEAD")


@pytest.fixture(scope="session")
def schema() -> dict[str, object]:
    loaded: dict[str, object] = json.loads(SCHEMA_PATH.read_text())
    return loaded


@pytest.fixture
def bare_repo(fixed_repo: tuple[Path, str], tmp_path: Path) -> Path:
    """A bare clone of `fixed_repo`: HEAD resolves to a commit, but there is no working tree."""
    repo, _ = fixed_repo
    bare = tmp_path / "bare.git"
    _git(tmp_path, "clone", "-q", "--bare", str(repo), str(bare))
    return bare


@pytest.fixture
def git_dir(fixed_repo: tuple[Path, str]) -> Path:
    """The `.git` folder of `fixed_repo`: HEAD resolves to a commit, but it isn't a working tree."""
    return fixed_repo[0] / ".git"
