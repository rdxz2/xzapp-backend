# xzapp

Personal app suite in one repo: **Finance** (plan and track personal finances month by month) and **Todo** (projects → tasks → subtasks, with an MCP server so Claude can manage tasks). One Django backend, one React frontend with a shared collapsible menu, one Postgres database.

## Stack
- **Backend** (`backend/`): Python 3.14 + `uv`, Django 6 + Django REST Framework, PostgreSQL 17 (SQLite fallback for tests). Project package `xzapp`, apps `finance` and `todo`.
- **Frontend** (`frontend/`): React 19 + TypeScript + Vite, Ant Design v6, react-router; `@ant-design/plots` (finance), dnd-kit, TipTap, chrono-node (todo).
- **MCP server** (`mcp/`): Python + official `mcp` SDK, stdio, talks to the Todo REST API.
- **Containers**: `postgres`, `backend`, `frontend` via Docker Compose.

## Finance (`/finance`)
Personal financial ledger that tracks monthly income and expenses across customizable boards ("buckets"). The goal is a tool to both **plan** (where income should go) and **track** (what was actually earned and spent) personal finances.

- Boards with per-month ledgers (Month-Of-Book, `YYYY-MM`) and board-wide categories.
- An income category (the month's income pool) feeding spending categories: rollover categories (funded with allocations, leftovers carry over), budgeted categories (a monthly budget that resets every month) or flow categories (unbudgeted, spending straight from the pool); everything, including the plan, is a transaction.
- Paid (actual) vs. unpaid (planned) rows, cumulative carry-over per category, balances chained across months.
- Each new month copies the previous month's income, allocations and recurring rows (installments, subscriptions) as planned rows.
- Quick add in one line (`coffee 25k food`) and name autocomplete that fills in a known name's category and amount.
- Month-end review: plan vs. actual per category, biggest overspend, and settling the month's unpaid rows (mark paid, delete, move to next month) before marking it reviewed.
- Needs-attention inbox with a sidebar badge: overdue and upcoming planned rows, over-budget categories, a negative unallocated pool and last month's review.
- Insights dashboard (trends, category breakdown, cycle burn).
- CSV import (with automatic month routing) and export.
- Responsive UI with dark mode.

## Todo (`/todo`)
- Project cards with pending / done / overdue counts and a progress bar; create, edit (name, emoji, color), archive, delete, drag to reorder.
- Task pages at `/todo/projects/<id>` and `/todo/tasks/<id>` with a breadcrumb (`Projects / Project / Task / Child / …`); subtasks show when you open their parent.
- A progress bar on every task with subtasks (direct children done / total).
- Quick add with live highlighting: `Buy paint tomorrow 5pm @errand p2` → deadline, tag (created if new), priority.
- Deadlines (date + time, or all day) shown as "Today 17:00", "Tomorrow", "Friday", "12 Nov"; red when overdue.
- Priorities p1–p4 as colored checkbox rings; completed tasks hidden by default or shown struck through.
- WYSIWYG markdown description (autosaved).
- Comments on every task (markdown, as many as you like); comments added by an AI agent through the MCP server are tagged "MCP".
- Drag to reorder tasks; "Move to…" another parent or project (whole subtree moves).
- Today (overdue + due today), Upcoming (by day; drag a task to another day to reschedule), Tags (rename, recolor, delete) and a per-tag task list.
- Responsive UI with dark mode.

## Quick start
```bash
make dd        # build and run all 3 containers
make ddd       # same, plus fresh node_modules/.venv volumes (after adding dependencies)
make up        # start in background
make down      # stop
make migrate   # apply DB migrations in a one-shot backend container
make test      # backend tests + MCP tool check + frontend lint + build
```
Frontend: http://localhost:5174 (proxies `/api` to the backend). Backend API: http://localhost:8001/api/finance and http://localhost:8001/api/todo. Postgres: `localhost:5432` (database `xzapp`). `make dd` / `make ddd` also print the LAN URL (`http://<this machine's IP>:5174`) for opening the app from a phone on the same Wi-Fi; `make lan-url` prints it on its own.

## MCP server (Claude Code / Claude Desktop)
Start the app first (`make up`); the MCP server calls the API at `http://localhost:8001/api/todo`. It needs `uv` on the host.

**Claude Code (every folder):** registered once at user scope, so any session in any repo can read and add todos:
```bash
claude mcp remove todo -s user      # once: drop the old registration that points at repos/todo
claude mcp add --scope user todo -e TODO_API_URL=http://localhost:8001/api/todo \
  -- /Users/xz2/.local/bin/uv --directory /Users/xz2/Documents/Personal/repos/xzapp/mcp run todo-mcp
claude mcp get todo                 # check it
claude mcp remove todo -s user      # undo
```
From another repo you can ask e.g. "add the TODOs from this module as tasks under my Work project".

**Claude Desktop:** add to `~/Library/Application Support/Claude/claude_desktop_config.json`, then restart Claude Desktop:
```json
{
  "mcpServers": {
    "todo": {
      "command": "/Users/xz2/.local/bin/uv",
      "args": ["--directory", "/Users/xz2/Documents/Personal/repos/xzapp/mcp", "run", "todo-mcp"],
      "env": { "TODO_API_URL": "http://localhost:8001/api/todo" }
    }
  }
}
```
Use the absolute path to `uv` (`which uv`): Claude Desktop does not load your shell `PATH`.

Optional env: `TODO_TZ` (IANA name, e.g. `Asia/Jakarta`) when the machine's local timezone is not the one you want for dates. Tools are listed in `mcp/README.md`.

## Layout
```
backend/    Django API (xzapp project, finance + todo apps) -> backend/README.md, backend/CLAUDE.md
frontend/   React client (src/finance, src/todo, shared shell) -> frontend/README.md, frontend/CLAUDE.md
mcp/        Todo MCP server -> mcp/README.md
.skills/    Agent skills (dev-frontend, xzapp-manage)
```

Business rules and contributor/agent guidelines live in [CLAUDE.md](CLAUDE.md).
