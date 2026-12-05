# xzapp-backend

Django REST API of the xzapp personal app suite and the source of truth for its Finance business rules. The client
is the Flutter app at `~/Documents/Personal/repos/xzapp` (Android, iOS, macOS, web). Business rules and
contributor/agent guidelines: [CLAUDE.md](CLAUDE.md). Deploy runbook: [docs/deploy.md](docs/deploy.md).

## Features
**Finance** (per user)
- Boards with per-month ledgers (Month-Of-Book, `YYYY-MM`) and board-wide categories.
- An income category (the month's income pool, always green) feeding spending categories: rollover (funded with allocations, leftovers carry over), budgeted (a monthly budget that resets every month) or flow (unbudgeted, spending straight from the pool); everything, including the plan, is a transaction.
- Paid (actual) vs. unpaid (planned) rows, cumulative carry-over per category, balances chained across months.
- Each new month copies the previous month's income, allocations and recurring rows (installments, subscriptions) as planned rows.
- Name suggestions per board (autocomplete and quick add in the app), bulk actions on selected rows (pay, unpay, recurring, delete, copy).
- CSV import (all or nothing, automatic month routing) and export.

**Todo** (shared by every logged-in user)
- Projects -> tasks -> subtasks (up to 10 levels), tags, deadlines, priorities, markdown descriptions, comments (by the user or by AI agents).
- Subtree move, sibling reorder, cross-project Today / Upcoming queries through task filters, live updates over SSE.
- MCP server (`mcp/`) so Claude can manage tasks.

**Accounts**: mandatory Google sign-in (allowlisted emails), API tokens that never expire (one per device, plus one for the MCP server).

## Stack
Python 3.14 + `uv`, Django 6 + Django REST Framework, django-rest-knox, google-auth, PostgreSQL 17 (SQLite fallback for tests), gunicorn + WhiteNoise. Project package `xzapp`, apps `accounts`, `finance`, `todo`. Production: Cloud Run + Postgres on a GCE VM ([docs/deploy.md](docs/deploy.md)).

## Quick start
```bash
make dd        # build and run postgres + backend (runserver with autoreload)
make ddd       # same, plus a fresh .venv volume (after adding dependencies)
make up        # start in background
make down      # stop
make migrate   # apply DB migrations in a one-shot backend container (back up first, see docs/deploy.md step 0)
make test      # backend tests (SQLite) + MCP tool check
```
API: http://localhost:8001/api/ (admin at `/api/admin/`). Postgres: `localhost:5432` (database `xzapp`). Local env: `docker-compose.yml` sets the dev values; put your Google client ids and email in a `.env` next to it (see `.env.example`). CORS allows any `http://localhost:<port>` origin locally (Flutter web dev server).

Without Docker: `uv run python manage.py runserver 8000` (SQLite at `db.sqlite3` unless `DB_HOST` is set).

## API contract
Base path `/api/`. JSON in and out. Every endpoint except `POST auth/google/` needs `Authorization: Token <token>`.

**Conventions**
- Amounts: decimal **strings** with 2 decimals in every response (`"12.50"`, `"-25000.00"`); requests accept a string or a number with up to 2 decimals.
- Dates `"YYYY-MM-DD"`, months `"YYYY-MM"`, timestamps ISO 8601 UTC (`"2026-12-05T08:57:00.123456Z"`), ids integers.
- Errors (4xx): `{"detail": "<user-facing message>"}`, shown as is. Validation errors add their per-field lists next to `detail` (e.g. `{"detail": "amount: Ensure that there are no more than 2 decimal places.", "amount": ["..."]}`); business-rule messages come without a field prefix (e.g. `"Amount is required."`). 401 = missing or bad token (the app should log out), 403 = not allowed, 404 = not found or another user's object.

### Auth
| Method, path | Request | Response |
| :--- | :--- | :--- |
| `POST auth/google/` (no token) | `{"id_token": "<Google ID token>"}` | 200 `{"token": "<knox token>", "user": {"email": "a@b.c", "name": "Ada Lovelace"}}`; 400 invalid token or missing `id_token`; 403 email not verified or not allowed |
| `GET auth/me/` | | 200 `{"email": str, "name": str}` (`name` = full name, else the email) |
| `POST auth/logout/` | | 204, deletes the token used |

### Finance (`finance/`)
**Board** object: `{"id": int, "user": int, "name": str, "created_at": str, "updated_at": str}`

**Category** object: `{"id": int, "board": int, "name": str, "order": int, "color": "#rrggbb", "is_income": bool, "budget_mode": "rollover" | "budgeted" | "flow", "archived_from": "YYYY-MM" | null, "created_at": str}`

**Transaction** object: `{"id": int, "category": int, "mob": int, "date": "YYYY-MM-DD", "name": str, "amount": "-25000.00", "is_paid": bool, "is_recurring": bool, "note": str, "type": "income" | "expense", "kind": "income" | "allocation" | "expense", "created_at": str, "updated_at": str}`. `amount` is signed; `type` mirrors its sign (`income` when >= 0); `kind` is its meaning (income category row, positive spending row, negative spending row).

| Method, path | Request | Response |
| :--- | :--- | :--- |
| `GET boards/` | | 200 `[Board]` (the user's, by id) |
| `POST boards/` | `{"name": str}` | 201 Board (an "Income" category comes with it) |
| `PATCH boards/{id}/` | `{"name": str}` | 200 Board |
| `DELETE boards/{id}/` | | 204 (months, categories, rows go with it) |
| `GET boards/{id}/mob_data/?mob=YYYY-MM[&auto_create=true]` | `mob` defaults to the current month | see below |
| `GET boards/{id}/suggestions/` | | 200 `[{"name": str, "category": int, "amount": "-25000.00", "count": int, "last_date": "YYYY-MM-DD"}]`, most used first, up to 300 |
| `POST boards/{id}/import_csv/` | multipart, field `file` (CSV, UTF-8) | 201 `{"success": true, "count": int, "message": "Imported 3 transactions."}`; 400 `{"detail": "Import failed with 2 errors:\nRow 2: ...\nRow 5: ...", "errors": ["Row 2: ...", "Row 5: ..."]}` (one error: `detail` is that line); 400 `{"detail"}` without a file |
| `GET boards/{id}/export_csv/` | | 200 `text/csv`, `Content-Disposition: attachment; filename="<board>_transactions.csv"`; columns `mob_date,trx_date,category,name,amount,note,is_paid` |
| `GET categories/?board={id}` | | 200 `[Category]` in board order |
| `POST categories/` | `{"board": int, "name": str, "color"?: "#rrggbb", "budget_mode"?: str}` | 201 Category (no color = random pool color, no mode = flow; an archived name is restored: same id) |
| `PATCH categories/{id}/` | any of `{"name", "color", "budget_mode"}` | 200 Category (a color for the income category is ignored) |
| `DELETE categories/{id}/?mob=YYYY-MM` | | 204 (rows from that month on deleted, category archived or deleted); 400 for the income category |
| `POST categories/reorder/` | `{"category_ids": [int, ...]}` | 200 `{"success": true}`; 400 when an id is unknown |
| `POST transactions/` | `{"category": int, "mob": int, "date": str, "name": str, "amount": str \| number, "type"?: "income" \| "expense", "is_paid"?: bool (true), "is_recurring"?: bool (false), "note"?: str}` | 201 Transaction. With `type` the amount's sign is set from it (income +, expense -); without, the amount keeps its sign |
| `PATCH transactions/{id}/` | any create field | 200 Transaction |
| `DELETE transactions/{id}/` | | 204 |
| `POST transactions/bulk/` | `{"ids": [int, ...], "action": "pay" \| "unpay" \| "recurring" \| "not_recurring" \| "delete" \| "copy"}` | 200 `{"count": int}` (rows touched; others' ids ignored) |

`mob_data` when the month does not exist (not the current month, no `auto_create=true`):
```json
{"exists": false, "mob": "2028-05", "board_id": 1, "period": {"start_date": "2028-05-01", "end_date": "2028-05-31"}}
```
Otherwise (no `exists` key; the month is created first when needed):
```json
{
  "board": {"id": 1, "user": 1, "name": "Personal", "created_at": "...", "updated_at": "..."},
  "mob": "2026-10",
  "mob_id": 12,
  "is_new_mob": false,
  "period": {"start_date": "2026-10-01", "end_date": "2026-10-31", "dates": ["2026-10-01", "...", "2026-10-31"]},
  "categories": [
    {
      "id": 3, "board": 1, "name": "Income", "order": 0, "color": "#52c41a", "is_income": true,
      "budget_mode": "flow", "archived_from": null,
      "carryover": "5000.00",
      "transactions": [Transaction, "..."]
    }
  ],
  "stats": {
    "starting_balance": "7500.00", "total_income": "0.00", "total_expenses": "0.00", "net_change": "0.00",
    "ending_balance": "7500.00", "remaining_percentage": 100.0,
    "expected_starting_balance": "7000.00", "expected_income": "0.00", "expected_expenses": "0.00",
    "expected_net_change": "0.00", "expected_ending_balance": "7000.00", "expected_percentage": 100.0,
    "allocated": "0.00", "flow_spent": "0.00", "unallocated": "5000.00"
  }
}
```
- `categories`: those shown in the month (not archived there, or with rows in it), in board order; `transactions` in ledger order (date, then creation). `carryover` per rules in CLAUDE.md (income = the pool).
- `stats` (amount strings): paid figures (`starting_balance`, `total_income`, `total_expenses` (negative), `net_change`, `ending_balance`), all-row figures (`expected_*`), `allocated` (rollover + budgeted allocations), `flow_spent` (positive), `unallocated` (may be negative). `remaining_percentage` / `expected_percentage` are numbers (ending balance / (starting balance + income) x 100, 0 when that is not positive).

### Todo (`todo/`)
Projects, tags, tasks, comments and the SSE stream: see `CLAUDE.md` ("Todo" endpoints). Same token header.

## MCP server (Claude Code / Claude Desktop)
The MCP server calls the Todo API with a token. Make one for your account (after your first Google login) with
`uv run python manage.py create_token <your-gmail> --name mcp` (locally, or against the production database, see
`docs/deploy.md` step 9). It needs `uv` on the host.

**Claude Code (every folder):** registered once at user scope:
```bash
claude mcp remove todo -s user      # drop an older registration first
claude mcp add --scope user todo -e TODO_API_URL=http://localhost:8001/api/todo -e XZAPP_API_TOKEN=<token> \
  -- /Users/xz2/.local/bin/uv --directory /Users/xz2/Documents/Personal/repos/xzapp-backend/mcp run todo-mcp
claude mcp get todo                 # check it
```
Use `TODO_API_URL=https://<domain>/api/todo` for the deployed API.

**Claude Desktop:** add to `~/Library/Application Support/Claude/claude_desktop_config.json`, then restart it:
```json
{
  "mcpServers": {
    "todo": {
      "command": "/Users/xz2/.local/bin/uv",
      "args": ["--directory", "/Users/xz2/Documents/Personal/repos/xzapp-backend/mcp", "run", "todo-mcp"],
      "env": { "TODO_API_URL": "http://localhost:8001/api/todo", "XZAPP_API_TOKEN": "<token>" }
    }
  }
}
```
Use the absolute path to `uv` (`which uv`): Claude Desktop does not load your shell `PATH`. Optional env: `TODO_TZ`
(IANA name, e.g. `Asia/Jakarta`). Tools are listed in `mcp/README.md`.

## Layout
```
xzapp/       settings, root URLs (/api/...), error handler
accounts/    Google login, tokens, create_token command
finance/     Finance app (models, serializers, views, services, claim_data command, tests)
todo/        Todo app
mcp/         Todo MCP server -> mcp/README.md
docs/        deploy.md
```
