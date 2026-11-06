"""Todo MCP server: run `todo-mcp` (stdio). Set TODO_API_URL (default http://localhost:8000/api/todo) and optionally TODO_TZ."""


def main() -> None:
    from .server import mcp

    mcp.run('stdio')
