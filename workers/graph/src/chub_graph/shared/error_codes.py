"""The worker's CHUB_E_GRAPH_* codes. Each one is also registered in @chub/core's error registry."""

REPO_NOT_FOUND = "CHUB_E_GRAPH_REPO_NOT_FOUND"
USAGE = "CHUB_E_GRAPH_USAGE"

ALL_CODES = (REPO_NOT_FOUND, USAGE)


class GraphError(Exception):
    """An expected worker failure with a stable code; the CLI picks the exit code from it."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
