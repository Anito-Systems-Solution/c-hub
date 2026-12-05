"""JSON-line logging with the same fields as @chub/core's logger (verification.md §4)."""

import json
import logging
import os
import secrets
import sys
import time
import traceback
from datetime import UTC, datetime
from typing import Any, TextIO

MODULE = "graph-worker"
CORRELATION_ENV = "CHUB_CORRELATION_ID"
_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
_MAX_CAUSES = 10
_LEVELS = {"WARNING": "warn", "CRITICAL": "fatal"}
_CONTEXT_FIELDS = ("workspace_id", "project_id", "session_id", "duration_ms")


def new_correlation_id() -> str:
    """A ULID-shaped id: 48 bits of milliseconds then 80 random bits, in Crockford base32."""
    value = (time.time_ns() // 1_000_000) << 80 | secrets.randbits(80)
    return "".join(_CROCKFORD[(value >> shift) & 31] for shift in range(125, -1, -5))


def _iso_time(created: float) -> str:
    """The same ISO 8601 UTC form as JavaScript's `Date.toISOString()`."""
    return datetime.fromtimestamp(created, UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _code_of(exc: BaseException) -> str:
    code = getattr(exc, "code", None)
    return code if isinstance(code, str) else "CHUB_E_INTERNAL"


def error_fields(exc: BaseException) -> dict[str, Any]:
    """The `error.*` fields: code, message, stack and the `__cause__` chain, outermost first."""
    chain: list[dict[str, str]] = []
    seen = {id(exc)}
    cause = exc.__cause__
    while cause is not None and id(cause) not in seen and len(chain) < _MAX_CAUSES:
        seen.add(id(cause))
        chain.append({"code": _code_of(cause), "message": str(cause)})
        cause = cause.__cause__
    stack = "".join(traceback.format_exception(exc))
    return {"code": _code_of(exc), "message": str(exc), "stack": stack, "cause": chain}


class JsonFormatter(logging.Formatter):
    """Formats each record as one JSON line; the record's message is the dotted event name."""

    def __init__(self, module: str = MODULE, feature: str | None = None, correlation_id: str | None = None) -> None:
        super().__init__()
        self.module = module
        self.feature = feature
        self.correlation_id = correlation_id or os.environ.get(CORRELATION_ENV) or new_correlation_id()

    def format(self, record: logging.LogRecord) -> str:
        line: dict[str, Any] = {
            "time": _iso_time(record.created),
            "level": _LEVELS.get(record.levelname, record.levelname.lower()),
            "module": self.module,
        }
        if self.feature is not None:
            line["feature"] = self.feature
        line["event"] = record.getMessage()
        line["correlation_id"] = getattr(record, "correlation_id", self.correlation_id)
        line.update({name: getattr(record, name) for name in _CONTEXT_FIELDS if hasattr(record, name)})
        if hasattr(record, "chub_error"):
            line["error"] = record.chub_error
        return json.dumps(line, default=str)


def configure(feature: str | None = None, stream: TextIO | None = None) -> logging.Logger:
    """Sends the worker's logs as JSON lines to stderr (or `stream`) and returns its logger."""
    handler = logging.StreamHandler(stream or sys.stderr)
    handler.setFormatter(JsonFormatter(feature=feature))
    logger = logging.getLogger(MODULE)
    logger.handlers = [handler]
    logger.setLevel(logging.DEBUG)
    logger.propagate = False
    return logger


def log_error(logger: logging.Logger, event: str, exc: BaseException) -> None:
    """Logs `event` at error level with the exception's `error.*` fields."""
    logger.error(event, extra={"chub_error": error_fields(exc)})
