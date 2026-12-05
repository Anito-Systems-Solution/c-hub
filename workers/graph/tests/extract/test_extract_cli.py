import json
import re
from pathlib import Path

import pytest
from graph_fixture import CORRELATION_ID, FIXED_SHA, REPO_ROOT, json_lines, run_cli, run_extract
from jsonschema import Draft202012Validator

from chub_graph.cli import EXIT_CODES, EXIT_INTERNAL
from chub_graph.shared.error_codes import ALL_CODES


def test_ac1_extracting_a_real_repo_writes_valid_empty_graph_json(
    fixed_repo: tuple[Path, str], tmp_path: Path, schema: dict[str, object]
) -> None:
    repo, sha = fixed_repo
    assert sha == FIXED_SHA
    out = tmp_path / "graph.json"

    result = run_extract(repo, out)

    assert result.returncode == 0, result.stderr

    graph = json.loads(out.read_text())
    Draft202012Validator(schema).validate(graph)
    assert graph == {"version": 1, "repo": {"commit": sha}, "nodes": [], "edges": [], "communities": []}
    lines = json_lines(result.stderr)
    events = {line["event"]: line for line in lines}
    assert events["graph.extract.started"]["correlation_id"] == CORRELATION_ID
    completed = events["graph.extract.completed"]
    assert completed["correlation_id"] == CORRELATION_ID
    assert completed["module"] == "graph-worker"
    assert isinstance(completed["duration_ms"], int)
    assert (completed["node_count"], completed["edge_count"]) == (0, 0)
    assert [line for line in lines if line["level"] == "error"] == []


def test_ac2_output_is_deterministic(fixed_repo: tuple[Path, str], tmp_path: Path) -> None:
    repo, _ = fixed_repo
    first, second = tmp_path / "one.json", tmp_path / "two.json"

    assert run_extract(repo, first).returncode == 0
    assert run_extract(repo, second).returncode == 0

    assert first.read_bytes() == second.read_bytes()


def test_ac3_a_path_that_is_not_a_git_repo_fails_with_a_code(tmp_path: Path) -> None:
    empty = tmp_path / "empty"
    empty.mkdir()
    out = tmp_path / "graph.json"

    result = run_extract(empty, out)

    assert result.returncode == 2
    assert not out.exists()
    errors = [line for line in json_lines(result.stderr) if line["level"] == "error"]
    assert len(errors) == 1
    [failed] = errors
    assert failed["event"] == "graph.extract.failed"
    assert failed["correlation_id"] == CORRELATION_ID
    error = failed["error"]
    assert isinstance(error, dict)
    assert error["code"] == "CHUB_E_GRAPH_REPO_NOT_FOUND"
    assert str(empty) in error["message"]


@pytest.mark.parametrize("kind", ["bare", "git-dir"])
def test_ac7_a_repo_without_a_working_tree_fails_with_repo_not_found(
    kind: str, bare_repo: Path, fixed_repo: tuple[Path, str], tmp_path: Path
) -> None:
    repo = bare_repo if kind == "bare" else fixed_repo[0] / ".git"
    out = tmp_path / "graph.json"

    result = run_extract(repo, out)

    assert result.returncode == 2, result.stderr
    assert not out.exists()
    errors = [line for line in json_lines(result.stderr) if line["level"] == "error"]
    assert len(errors) == 1
    [failed] = errors
    assert failed["event"] == "graph.extract.failed"
    error = failed["error"]
    assert isinstance(error, dict)
    assert error["code"] == "CHUB_E_GRAPH_REPO_NOT_FOUND"
    assert str(repo) in error["message"]


@pytest.mark.parametrize(
    ("args", "detail"),
    [
        ((), "command"),
        (("extract",), "repo"),
        (("extract", "."), "--out"),
        (("export", ".", "--out", "x.json"), "export"),
        (("extract", ".", "--out", "x.json", "--bogus"), "--bogus"),
    ],
)
def test_ac8_a_usage_error_exits_64_with_one_json_error_line(args: tuple[str, ...], detail: str) -> None:
    result = run_cli(*args)

    assert result.returncode == 64, result.stderr
    assert result.stdout == ""
    lines = result.stderr.splitlines()
    assert lines, "expected a JSON error line on stderr"
    assert all(line.startswith("{") for line in lines), result.stderr
    errors = [line for line in json_lines(result.stderr) if line["level"] == "error"]
    assert len(errors) == 1
    [failed] = errors
    assert failed["event"] == "graph.usage.invalid"
    assert failed["correlation_id"] == CORRELATION_ID
    error = failed["error"]
    assert isinstance(error, dict)
    assert error["code"] == "CHUB_E_GRAPH_USAGE"
    assert detail in error["message"]
    assert "usage: chub-graph" in error["message"]


def test_help_still_prints_usage_and_exits_0() -> None:
    result = run_cli("extract", "--help")

    assert result.returncode == 0, result.stderr
    assert "usage: chub-graph extract" in result.stdout


def test_ac5_worker_codes_exist_in_the_shared_registry() -> None:
    registry = (REPO_ROOT / "packages/core/src/errors/domain/error-registry.ts").read_text()
    registered = set(re.findall(r"^\s+(CHUB_E_[A-Z_]+):", registry, flags=re.MULTILINE))

    assert ALL_CODES
    assert set(ALL_CODES) <= registered


def test_each_worker_code_has_its_own_documented_exit_code() -> None:
    contract = (REPO_ROOT / "docs/agents/architecture.md").read_text()
    exits = [EXIT_CODES[code] for code in ALL_CODES]

    assert len(set(exits)) == len(exits), "two CHUB_E_GRAPH_* codes share an exit code"
    assert not {0, EXIT_INTERNAL} & set(exits)
    for code, exit_code in EXIT_CODES.items():
        assert f"`{exit_code}` " in contract and f"(`{code}`)" in contract, f"{code} missing from the contract"
