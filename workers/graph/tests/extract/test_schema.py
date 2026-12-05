import copy
from typing import Any

import pytest
from jsonschema import Draft202012Validator

VALID: dict[str, Any] = {
    "version": 1,
    "repo": {"commit": "0123456789abcdef0123456789abcdef01234567"},
    "nodes": [
        {"id": "a", "label": "a()", "kind": "function", "source_file": "a.py", "source_location": "L1"},
        {"id": "b", "label": "b", "kind": "variable", "source_file": "b.ts", "source_location": "L1"},
    ],
    "edges": [
        {
            "source": "a",
            "target": "b",
            "relation": "calls",
            "confidence": "EXTRACTED",
            "confidence_score": 1.0,
            "source_file": "a.py",
            "source_location": "L2",
        }
    ],
    "communities": [{"id": "c0", "members": ["a", "b"]}],
}


def _guessed_confidence() -> dict[str, Any]:
    doc = copy.deepcopy(VALID)
    doc["edges"][0]["confidence"] = "GUESSED"
    return doc


def _missing_commit() -> dict[str, Any]:
    doc = copy.deepcopy(VALID)
    del doc["repo"]["commit"]
    return doc


def _extra_top_level_key() -> dict[str, Any]:
    doc = copy.deepcopy(VALID)
    doc["generated_at"] = "2025-01-01T00:00:00Z"
    return doc


def test_a_complete_document_is_valid(schema: dict[str, Any]) -> None:
    Draft202012Validator.check_schema(schema)
    assert list(Draft202012Validator(schema).iter_errors(VALID)) == []


@pytest.mark.parametrize(
    ("document", "pointer", "validator"),
    [
        (_guessed_confidence(), "/edges/0/confidence", "enum"),
        (_missing_commit(), "/repo", "required"),
        (_extra_top_level_key(), "", "additionalProperties"),
    ],
    ids=["guessed-confidence", "missing-commit", "extra-top-level-key"],
)
def test_ac4_the_schema_rejects_broken_documents(
    schema: dict[str, Any], document: dict[str, Any], pointer: str, validator: str
) -> None:
    errors = list(Draft202012Validator(schema).iter_errors(document))

    assert [(_pointer(e.absolute_path), e.validator) for e in errors] == [(pointer, validator)]


def _pointer(path: Any) -> str:
    return "".join(f"/{part}" for part in path)
