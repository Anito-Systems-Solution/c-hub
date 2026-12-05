import io
import json
import logging
import re

import pytest

from chub_graph.shared import json_log


def _lines(stream: io.StringIO) -> list[dict[str, object]]:
    return [json.loads(line) for line in stream.getvalue().splitlines()]


def _logger(monkeypatch: pytest.MonkeyPatch, correlation_id: str | None) -> tuple[logging.Logger, io.StringIO]:
    if correlation_id is None:
        monkeypatch.delenv(json_log.CORRELATION_ENV, raising=False)
    else:
        monkeypatch.setenv(json_log.CORRELATION_ENV, correlation_id)
    stream = io.StringIO()
    return json_log.configure(feature="extract", stream=stream), stream


def test_line_has_the_shared_fields(monkeypatch: pytest.MonkeyPatch) -> None:
    logger, stream = _logger(monkeypatch, "01JHTESTCORRELATION0000000")

    logger.info("graph.extract.finished", extra={"project_id": "p_1", "duration_ms": 12})

    [line] = _lines(stream)
    assert line["level"] == "info"
    assert line["module"] == "graph-worker"
    assert line["feature"] == "extract"
    assert line["event"] == "graph.extract.finished"
    assert line["correlation_id"] == "01JHTESTCORRELATION0000000"
    assert line["project_id"] == "p_1"
    assert line["duration_ms"] == 12
    assert str(line["time"]).endswith("Z")


def test_missing_correlation_id_is_generated_ulid_shaped(monkeypatch: pytest.MonkeyPatch) -> None:
    logger, stream = _logger(monkeypatch, None)

    logger.warning("graph.extract.slow")

    [line] = _lines(stream)
    assert line["level"] == "warn"
    assert re.fullmatch(r"[0-9A-HJKMNP-TV-Z]{26}", str(line["correlation_id"]))


def test_log_error_writes_the_cause_chain(monkeypatch: pytest.MonkeyPatch) -> None:
    logger, stream = _logger(monkeypatch, "01JHTESTCORRELATION0000000")
    root = OSError("disk gone")
    middle = ValueError("bad file")
    middle.__cause__ = root
    outer = RuntimeError("extract failed")
    outer.__cause__ = middle

    json_log.log_error(logger, "graph.extract.failed", outer)

    [line] = _lines(stream)
    assert line["level"] == "error"
    assert line["error"] == {
        "code": "CHUB_E_INTERNAL",
        "message": "extract failed",
        "stack": json_log.error_fields(outer)["stack"],
        "cause": [
            {"code": "CHUB_E_INTERNAL", "message": "bad file"},
            {"code": "CHUB_E_INTERNAL", "message": "disk gone"},
        ],
    }


def test_cause_cycle_stops() -> None:
    first = RuntimeError("a")
    second = RuntimeError("b")
    first.__cause__ = second
    second.__cause__ = first

    assert json_log.error_fields(first)["cause"] == [{"code": "CHUB_E_INTERNAL", "message": "b"}]
