"""The Graph JSON v1 document and its one deterministic serialisation."""

import json
from typing import Any

GRAPH_JSON_VERSION = 1


def empty_graph(commit: str) -> dict[str, Any]:
    """A complete Graph JSON v1 document with no nodes, edges or communities (M0: no extraction yet)."""
    return {"version": GRAPH_JSON_VERSION, "repo": {"commit": commit}, "nodes": [], "edges": [], "communities": []}


def to_json(graph: dict[str, Any]) -> str:
    """Sorted keys and no timestamps, so the same repo and commit always give byte-identical output."""
    return json.dumps(graph, sort_keys=True, indent=2, ensure_ascii=False) + "\n"
