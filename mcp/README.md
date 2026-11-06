# todo-mcp

MCP server (stdio) that lets Claude manage the Todo app through its REST API. Setup is in the root `README.md`.

- Entry point: `todo-mcp` (`src/todo_mcp/__init__.py:main`), tools in `src/todo_mcp/server.py`, HTTP client in `src/todo_mcp/client.py`.
- Env: `TODO_API_URL` (default `http://localhost:8000/api/todo`), `TODO_TZ` (optional IANA timezone; default is the machine's local zone).
- Deadlines in: `YYYY-MM-DD` (all day) or `YYYY-MM-DDTHH:MM` (local time, or with an offset). Out: the same shape in local time.
- API errors come back as tool errors with the API's message (e.g. the 10-level nesting limit).

## Tools
| Area | Tools |
| :--- | :--- |
| Projects | `list_projects`, `create_project`, `update_project` (incl. archive), `delete_project`, `reorder_projects` |
| Tasks | `list_tasks` (filters: project, parent, status, tag, priority, search, deadline range), `get_task` (description + children), `get_project_tree`, `create_task`, `create_tasks`, `update_task`, `complete_task`, `move_task`, `reorder_tasks`, `delete_task` |
| Views | `today_tasks` (overdue + today), `upcoming_tasks` (by day) |
| Tags | `list_tags`, `create_tag`, `update_tag`, `delete_tag` |

Check it locally: `make test` (lists the tools) or `make mcp-check` (runs the server on stdio).
