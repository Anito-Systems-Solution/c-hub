"""Shared helpers for the extract tests: run the real CLI and read its JSON lines."""

import json
import os
import subprocess
from pathlib import Path

WORKER = Path(__file__).resolve().parents[2]
REPO_ROOT = WORKER.parents[1]
SCHEMA_PATH = REPO_ROOT / "packages/core/schemas/graph-json-v1.schema.json"
CORRELATION_ID = "01JHTESTCORR00000000000000"
# The fixture repo's commit: same files, author, committer and dates always give this SHA.
FIXED_SHA = "9701b0d38fe99b23cd8c7b3aba1732f3a5327038"


def run_extract(repo: Path, out: Path) -> subprocess.CompletedProcess[str]:
    """Runs `uv run chub-graph extract` as a child process, the way the server will."""
    return run_cli("extract", str(repo), "--out", str(out))


def run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    """Runs `uv run chub-graph <args>` as a child process, with git's default config (no host config)."""
    env = {
        **os.environ,
        "CHUB_CORRELATION_ID": CORRELATION_ID,
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_SYSTEM": os.devnull,
    }
    return subprocess.run(
        ["uv", "run", "--locked", "chub-graph", *args],
        cwd=WORKER,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def json_lines(text: str) -> list[dict[str, object]]:
    return [json.loads(line) for line in text.splitlines() if line.startswith("{")]


def only_error(stderr: str) -> tuple[dict[str, object], dict[str, object]]:
    """The one `error` line in the worker's stderr and its `error` object; fails unless there is exactly one."""
    errors = [line for line in json_lines(stderr) if line["level"] == "error"]
    assert len(errors) == 1, stderr
    [failed] = errors
    error = failed["error"]
    assert isinstance(error, dict)
    return failed, error
