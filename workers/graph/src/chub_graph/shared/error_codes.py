"""The worker's CHUB_E_GRAPH_* codes. Each one is also registered in @chub/core's error registry."""

REPO_NOT_FOUND = "CHUB_E_GRAPH_REPO_NOT_FOUND"

ALL_CODES = (REPO_NOT_FOUND,)


class GraphError(Exception):
    """An expected worker failure with a stable code; the CLI exits with `exit_code`."""

    def __init__(self, code: str, message: str, exit_code: int = 1) -> None:
        super().__init__(message)
        self.code = code
        self.exit_code = exit_code
