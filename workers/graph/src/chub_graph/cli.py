"""`chub-graph extract <repo> --out <file>`: the worker's only entry point."""

import argparse
import logging
import sys
import time
from collections.abc import Sequence
from pathlib import Path
from typing import NoReturn

from chub_graph.extract import empty_graph, head_commit, to_json
from chub_graph.shared import json_log
from chub_graph.shared.error_codes import REPO_NOT_FOUND, USAGE, GraphError

EXIT_INTERNAL = 1
# Exit codes per CHUB_E_GRAPH_* code, one each, so the server can tell failures apart by exit code alone
# (docs/agents/architecture.md, Graph JSON v1). Any code not listed exits EXIT_INTERNAL.
EXIT_CODES = {REPO_NOT_FOUND: 2, USAGE: 64}


class _Parser(argparse.ArgumentParser):
    """Raises a CHUB_E_GRAPH_USAGE error instead of printing usage text and exiting 2."""

    def error(self, message: str) -> NoReturn:
        raise GraphError(USAGE, f"{message} ({self.format_usage().strip()})")


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="chub-graph", description="chub's graph extraction worker")
    commands = parser.add_subparsers(dest="command", required=True)
    extract = commands.add_parser("extract", help="write Graph JSON v1 for a git working tree's HEAD commit")
    extract.add_argument("repo", type=Path, help="root of the git working tree")
    extract.add_argument("--out", type=Path, required=True, help="file to write the Graph JSON to")
    return parser


def _extract(logger: logging.Logger, repo: Path, out: Path) -> None:
    started = time.monotonic()
    logger.info("graph.extract.started")
    graph = empty_graph(head_commit(repo))
    out.write_text(to_json(graph), encoding="utf-8")
    logger.info(
        "graph.extract.completed",
        extra={
            "duration_ms": round((time.monotonic() - started) * 1000),
            "node_count": len(graph["nodes"]),
            "edge_count": len(graph["edges"]),
        },
    )


def main(argv: Sequence[str] | None = None) -> int:
    try:
        args = _parser().parse_args(argv)
    except GraphError as exc:
        json_log.log_error(json_log.configure(), "graph.usage.invalid", exc)
        return EXIT_CODES.get(exc.code, EXIT_INTERNAL)
    logger = json_log.configure(feature="extract")
    try:
        _extract(logger, args.repo, args.out)
    except GraphError as exc:
        json_log.log_error(logger, "graph.extract.failed", exc)
        return EXIT_CODES.get(exc.code, EXIT_INTERNAL)
    except Exception as exc:
        json_log.log_error(logger, "graph.extract.failed", exc)
        return EXIT_INTERNAL
    return 0


if __name__ == "__main__":
    sys.exit(main())
