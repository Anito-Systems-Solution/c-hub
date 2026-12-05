"""Reads the HEAD commit of a git working tree."""

import os
import subprocess
from pathlib import Path

from chub_graph.shared.error_codes import REPO_NOT_FOUND, GraphError

_GIT_TIMEOUT_SECONDS = 30


def head_commit(repo: Path) -> str:
    """The 40-hex SHA of HEAD at `repo`'s root.

    Raises GraphError unless `repo` is a git working tree with a commit: a bare repo or a `.git` folder has
    a HEAD but no files to extract, so both are rejected.
    """
    root = repo.resolve()
    if not root.is_dir():
        raise _not_found(repo)
    # Stop git searching parent folders, so a plain folder inside another repo isn't mistaken for it.
    env = {**os.environ, "GIT_CEILING_DIRECTORIES": str(root.parent)}
    result = subprocess.run(
        ["git", "rev-parse", "--is-inside-work-tree", "--verify", "--quiet", "HEAD^{commit}"],
        cwd=root,
        env=env,
        capture_output=True,
        text=True,
        timeout=_GIT_TIMEOUT_SECONDS,
        check=False,
    )
    if result.returncode != 0:
        raise _not_found(repo)
    inside_work_tree, _, sha = result.stdout.partition("\n")
    if inside_work_tree != "true":
        raise _not_found(repo)
    return sha.strip()


def _not_found(repo: Path) -> GraphError:
    return GraphError(REPO_NOT_FOUND, f"Not a git working tree with a commit: {repo}")
